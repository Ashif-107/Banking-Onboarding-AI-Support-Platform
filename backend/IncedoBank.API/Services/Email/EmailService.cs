// Services/Email/EmailService.cs
// Sends transactional emails via Resend (free: 3,000 emails/month) with safe dev logging fallback

using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace IncedoBank.API.Services.Email;

public interface IEmailService
{
    Task SendNotificationEmailAsync(string toEmail, string subject, string htmlBody, CancellationToken ct = default);
}

public class EmailService(
    IHttpClientFactory httpFactory,
    IConfiguration config,
    ILogger<EmailService> logger) : IEmailService
{
    private const string ResendUrl = "https://api.resend.com/emails";

    public async Task SendNotificationEmailAsync(
        string toEmail, string subject, string htmlBody, CancellationToken ct = default)
    {
        var apiKey = config["Resend:ApiKey"];
        if (string.IsNullOrWhiteSpace(apiKey) || apiKey.Contains("your-resend-api-key", StringComparison.OrdinalIgnoreCase))
        {
            logger.LogInformation("[Email Dev Fallback] To={Email} | Subject={Subject}", toEmail, subject);
            return;
        }

        try
        {
            var client = httpFactory.CreateClient("resend");
            client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);

            var payload = new
            {
                from = $"{config["Resend:FromName"] ?? "IncedoBank"} <{config["Resend:FromEmail"] ?? "onboarding@resend.dev"}>",
                to = new[] { toEmail },
                subject,
                html = htmlBody
            };

            var content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");
            var response = await client.PostAsync(ResendUrl, content, ct);

            if (!response.IsSuccessStatusCode)
            {
                var err = await response.Content.ReadAsStringAsync(ct);
                logger.LogWarning("Resend API returned {Status}: {Error}", response.StatusCode, err);
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Email delivery failed for {Email}; continuing workflow", toEmail);
        }
    }
}
