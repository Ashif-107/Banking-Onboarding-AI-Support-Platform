// Services/Storage/R2StorageService.cs
// Cloudflare R2 storage (S3-compatible, zero egress fees) with local filesystem dev fallback

using Amazon.S3;
using Amazon.S3.Model;

namespace IncedoBank.API.Services.Storage;

public interface IStorageService
{
    bool IsR2Configured { get; }
    Task<string> GenerateUploadUrlAsync(string objectKey, string contentType, int expiryMinutes = 15, CancellationToken ct = default);
    Task<string> GenerateDownloadUrlAsync(string objectKey, int expiryMinutes = 60, CancellationToken ct = default);
    Task SaveLocalAsync(string objectKey, Stream stream, CancellationToken ct = default);
    Task DeleteObjectAsync(string objectKey, CancellationToken ct = default);
}

public class R2StorageService(
    IAmazonS3 s3Client,
    IConfiguration config,
    IWebHostEnvironment env,
    ILogger<R2StorageService> logger) : IStorageService
{
    private string BucketName => config["Cloudflare:R2:BucketName"] ?? "incedo-bank-docs";

    public bool IsR2Configured
    {
        get
        {
            var accountId = config["Cloudflare:R2:AccountId"];
            var accessKey = config["Cloudflare:R2:AccessKeyId"];
            return !string.IsNullOrWhiteSpace(accountId)
                && !accountId.Contains("your-cloudflare", StringComparison.OrdinalIgnoreCase)
                && !string.IsNullOrWhiteSpace(accessKey)
                && !accessKey.Contains("your-r2", StringComparison.OrdinalIgnoreCase);
        }
    }

    public Task<string> GenerateUploadUrlAsync(
        string objectKey, string contentType, int expiryMinutes = 15, CancellationToken ct = default)
    {
        if (!IsR2Configured)
        {
            // Fall back to local backend upload endpoint so KYC works without Cloudflare credentials
            return Task.FromResult($"/api/kyc/local-upload?objectKey={Uri.EscapeDataString(objectKey)}");
        }

        var request = new GetPreSignedUrlRequest
        {
            BucketName = BucketName,
            Key = objectKey,
            Verb = HttpVerb.PUT,
            Expires = DateTime.UtcNow.AddMinutes(expiryMinutes),
            ContentType = contentType
        };

        var url = s3Client.GetPreSignedURL(request);
        logger.LogDebug("Generated R2 upload URL for {ObjectKey}", objectKey);
        return Task.FromResult(url);
    }

    public Task<string> GenerateDownloadUrlAsync(
        string objectKey, int expiryMinutes = 60, CancellationToken ct = default)
    {
        if (!IsR2Configured)
        {
            return Task.FromResult($"/api/kyc/local-file?objectKey={Uri.EscapeDataString(objectKey)}");
        }

        var request = new GetPreSignedUrlRequest
        {
            BucketName = BucketName,
            Key = objectKey,
            Verb = HttpVerb.GET,
            Expires = DateTime.UtcNow.AddMinutes(expiryMinutes)
        };

        return Task.FromResult(s3Client.GetPreSignedURL(request));
    }

    public async Task SaveLocalAsync(string objectKey, Stream stream, CancellationToken ct = default)
    {
        var baseDir = Path.Combine(env.ContentRootPath, "App_Data", "uploads");
        var sanitized = objectKey.Replace('/', Path.DirectorySeparatorChar);
        var fullPath = Path.GetFullPath(Path.Combine(baseDir, sanitized));

        // Guard against directory traversal
        if (!fullPath.StartsWith(Path.GetFullPath(baseDir), StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Invalid object key path.");

        Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);
        await using var fileStream = File.Create(fullPath);
        await stream.CopyToAsync(fileStream, ct);
        logger.LogInformation("Saved local KYC document to {Path}", fullPath);
    }

    public async Task DeleteObjectAsync(string objectKey, CancellationToken ct = default)
    {
        if (!IsR2Configured) return;
        await s3Client.DeleteObjectAsync(BucketName, objectKey, ct);
        logger.LogInformation("Deleted R2 object {ObjectKey}", objectKey);
    }
}
