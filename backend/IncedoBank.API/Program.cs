// Program.cs — Main application entry point

using Amazon;
using Amazon.S3;
using IncedoBank.API.Hubs;
using IncedoBank.API.Infrastructure.Persistence;
using IncedoBank.API.Services.AI;
using IncedoBank.API.Services.Documents;
using IncedoBank.API.Services.Email;
using IncedoBank.API.Services.NBA;
using IncedoBank.API.Services.Storage;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using Serilog;
using StackExchange.Redis;

Log.Logger = new LoggerConfiguration()
    .WriteTo.Console()
    .CreateBootstrapLogger();

try
{
    var builder = WebApplication.CreateBuilder(args);

    // Trust forwarded scheme/address headers from the local reverse proxy only.
    builder.Services.Configure<ForwardedHeadersOptions>(options =>
    {
        options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    });

    // ---------------------------------------------------------------
    // Serilog
    // ---------------------------------------------------------------
    builder.Host.UseSerilog((ctx, cfg) =>
        cfg.ReadFrom.Configuration(ctx.Configuration)
           .WriteTo.Console());

    // ---------------------------------------------------------------
    // PostgreSQL (Neon in production, local Docker in dev)
    // ---------------------------------------------------------------
    var pgConnection = builder.Configuration.GetConnectionString("DefaultConnection")
        ?? throw new InvalidOperationException("DefaultConnection is not configured.");
    var dataSourceBuilder = new NpgsqlDataSourceBuilder(pgConnection);
    dataSourceBuilder.EnableDynamicJson();
    dataSourceBuilder.UseVector();
    var dataSource = dataSourceBuilder.Build();

    builder.Services.AddSingleton(dataSource);
    builder.Services.AddDbContext<AppDbContext>(opt =>
        opt.UseNpgsql(dataSource, npgsql => npgsql.UseVector()));

    // ---------------------------------------------------------------
    // Redis (Upstash in production, local Docker in dev)
    // ---------------------------------------------------------------
    var redisConnection = builder.Configuration.GetConnectionString("Redis") ?? "localhost:6379";
    var redisOptions = ConfigurationOptions.Parse(redisConnection);
    redisOptions.AbortOnConnectFail = false;

    builder.Services.AddSingleton<IConnectionMultiplexer>(_ =>
        ConnectionMultiplexer.Connect(redisOptions));
    builder.Services.AddStackExchangeRedisCache(opt => opt.ConfigurationOptions = redisOptions);

    // ---------------------------------------------------------------
    // Amazon S3 (use the ECS task role in AWS; local uploads remain available without a bucket)
    // ---------------------------------------------------------------
    var s3BucketName = builder.Configuration["AWS:S3:BucketName"];
    var s3RegionName = builder.Configuration["AWS:Region"] ?? "ap-south-1";
    builder.Services.AddSingleton<IAmazonS3>(_ => string.IsNullOrWhiteSpace(s3BucketName)
        ? new AmazonS3Client(new Amazon.Runtime.AnonymousAWSCredentials(), RegionEndpoint.GetBySystemName(s3RegionName))
        : new AmazonS3Client(RegionEndpoint.GetBySystemName(s3RegionName)));
    builder.Services.AddScoped<IStorageService, S3StorageService>();

    // ---------------------------------------------------------------
    // HTTP Clients (Groq, HuggingFace, Resend)
    // ---------------------------------------------------------------
    builder.Services.AddHttpClient("groq", c =>
    {
        c.BaseAddress = new Uri("https://api.groq.com/");
        c.Timeout = TimeSpan.FromSeconds(30);
    });
    builder.Services.AddHttpClient("huggingface", c =>
    {
        c.BaseAddress = new Uri("https://api-inference.huggingface.co/");
        c.Timeout = TimeSpan.FromSeconds(20);
    });
    builder.Services.AddHttpClient("resend", c =>
    {
        c.Timeout = TimeSpan.FromSeconds(15);
    });

    // ---------------------------------------------------------------
    // Domain, Document, Email & AI Services
    // ---------------------------------------------------------------
    builder.Services.AddScoped<IGroqService, GroqService>();
    builder.Services.AddScoped<ISentimentService, SentimentService>();
    builder.Services.AddScoped<INBAService, NBAService>();
    builder.Services.AddScoped<ICertificateService, CertificateService>();
    builder.Services.AddScoped<IEmailService, EmailService>();

    // ---------------------------------------------------------------
    // SignalR (real-time WebSocket)
    // ---------------------------------------------------------------
    builder.Services.AddSignalR();
    builder.Services.AddSingleton<IUserIdProvider, SubUserIdProvider>();
    builder.Services.AddScoped<INotificationPusher, NotificationPusher>();

    // ---------------------------------------------------------------
    // JWT Auth — Verifies Clerk-issued JWTs
    // ---------------------------------------------------------------
    var clerkJwksUrl = builder.Configuration["Clerk:JwksUrl"]!;

    builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
        .AddJwtBearer(options =>
        {
            options.MapInboundClaims = false; // preserve "sub" claim directly
            options.Authority = builder.Configuration["Clerk:Authority"];
            options.TokenValidationParameters = new TokenValidationParameters
            {
                ValidateAudience = false,
                ValidateIssuer = true,
                ValidIssuer = builder.Configuration["Clerk:Issuer"],
                ValidateLifetime = true,
                ValidateIssuerSigningKey = true,
                NameClaimType = "sub",
                IssuerSigningKeyResolver = (_, _, _, _) =>
                {
                    using var http = new HttpClient();
                    var jwks = http.GetStringAsync(clerkJwksUrl).Result;
                    return new JsonWebKeySet(jwks).GetSigningKeys();
                }
            };

            // Allow JWT from SignalR query string
            options.Events = new JwtBearerEvents
            {
                OnMessageReceived = ctx =>
                {
                    var accessToken = ctx.Request.Query["access_token"];
                    var path = ctx.HttpContext.Request.Path;
                    if (!string.IsNullOrEmpty(accessToken) && path.StartsWithSegments("/hubs"))
                        ctx.Token = accessToken;
                    return Task.CompletedTask;
                }
            };
        });

    builder.Services.AddAuthorization();

    // ---------------------------------------------------------------
    // CORS — allow Next.js dev + Vercel prod
    // ---------------------------------------------------------------
    builder.Services.AddCors(opt =>
    {
        opt.AddDefaultPolicy(policy =>
        {
            policy
                .WithOrigins("http://localhost:3000")
                .SetIsOriginAllowed(origin =>
                    origin.StartsWith("http://localhost:") ||
                    origin.EndsWith(".vercel.app", StringComparison.OrdinalIgnoreCase))
                .AllowAnyHeader()
                .AllowAnyMethod()
                .AllowCredentials();
        });
    });

    // ---------------------------------------------------------------
    // Controllers
    // ---------------------------------------------------------------
    builder.Services.AddControllers();
    builder.Services.AddEndpointsApiExplorer();

    // ---------------------------------------------------------------
    // Health Checks
    // ---------------------------------------------------------------
    builder.Services.AddHealthChecks()
        .AddNpgSql(builder.Configuration.GetConnectionString("DefaultConnection")!, name: "postgres")
        .AddRedis(redisConnection, name: "redis");

    // ===================================================================
    var app = builder.Build();
    // ===================================================================

    app.UseForwardedHeaders();
    app.UseSerilogRequestLogging();

    if (app.Environment.IsDevelopment())
    {
        try
        {
            using var scope = app.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Database.EnsureCreatedAsync();
        }
        catch (Exception ex)
        {
            Log.Warning(ex, "Database initialization check skipped (tables may already exist or DB is offline)");
        }
    }

    if (!app.Environment.IsDevelopment())
    {
        app.UseHttpsRedirection();
    }

    app.UseCors();
    app.UseAuthentication();
    app.UseAuthorization();

    app.MapControllers();
    app.MapHub<NotificationHub>("/hubs/notifications");
    app.MapHealthChecks("/health");

    Log.Information("IncedoBank API starting on {Env}", app.Environment.EnvironmentName);
    await app.RunAsync();
}
catch (Exception ex)
{
    Log.Fatal(ex, "Application startup failed");
    throw;
}
finally
{
    Log.CloseAndFlush();
}
