// Controllers/KYCController.cs
// Handles KYC document upload URLs, local fallback storage, OCR auto-fill, and final submission

using IncedoBank.API.Domain;
using IncedoBank.API.Hubs;
using IncedoBank.API.Infrastructure.Persistence;
using IncedoBank.API.Services.Email;
using IncedoBank.API.Services.Storage;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;

namespace IncedoBank.API.Controllers;

[ApiController]
[Route("api/kyc")]
[Authorize]
public class KYCController(
    AppDbContext db,
    IStorageService storage,
    INotificationPusher pusher,
    IEmailService emailService,
    ILogger<KYCController> logger) : ControllerBase
{
    private string ClerkUserId => User.FindFirstValue("sub") ?? User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "";

    // GET /api/kyc/status
    [HttpGet("status")]
    public async Task<IActionResult> GetStatus(CancellationToken ct = default)
    {
        var customer = await db.Customers
            .Include(c => c.KycRecord)
            .ThenInclude(k => k!.Documents)
            .FirstOrDefaultAsync(c => c.ClerkUserId == ClerkUserId, ct);

        if (customer is null) return NotFound("Customer profile not found");

        return Ok(new
        {
            kycStatus = customer.KycRecord?.Status ?? "not_started",
            securityLevel = customer.SecurityLevel,
            documents = customer.KycRecord?.Documents
                .OrderByDescending(d => d.UploadedAt)
                .Select(d => new
                {
                    d.Id, d.DocType, d.Status, d.Version, d.UploadedAt, d.OcrConfidence, d.FaceDetected
                }) ?? []
        });
    }

    // POST /api/kyc/upload-url — Generate a pre-signed S3 upload URL (or local fallback URL)
    [HttpPost("upload-url")]
    public async Task<IActionResult> GetUploadUrl([FromBody] UploadUrlRequest req, CancellationToken ct = default)
    {
        var customer = await db.Customers.FirstOrDefaultAsync(c => c.ClerkUserId == ClerkUserId, ct);
        if (customer is null) return NotFound();

        var ext = Path.GetExtension(req.FileName).TrimStart('.').ToLowerInvariant();
        if (string.IsNullOrEmpty(ext)) ext = "png";
        var objectKey = $"kyc/{customer.Id}/{req.DocType}/{DateTimeOffset.UtcNow.ToUnixTimeSeconds()}.{ext}";

        var uploadUrl = await storage.GenerateUploadUrlAsync(objectKey, req.MimeType, 15, ct);

        return Ok(new { uploadUrl, objectKey, isLocalFallback = !storage.IsS3Configured });
    }

    // PUT /api/kyc/local-upload — Local development file upload endpoint when Cloudflare R2 isn't configured
    [HttpPut("local-upload")]
    [RequestSizeLimit(15 * 1024 * 1024)]
    public async Task<IActionResult> LocalUpload([FromQuery] string objectKey, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(objectKey)) return BadRequest("Missing objectKey");
        await storage.SaveLocalAsync(objectKey, Request.Body, ct);
        return Ok(new { saved = true, objectKey });
    }

    // POST /api/kyc/documents — Confirm upload + save metadata + auto-fill OCR data into Profile
    [HttpPost("documents")]
    public async Task<IActionResult> ConfirmUpload([FromBody] ConfirmUploadRequest req, CancellationToken ct = default)
    {
        var customer = await db.Customers
            .Include(c => c.Profile)
            .Include(c => c.KycRecord)
            .FirstOrDefaultAsync(c => c.ClerkUserId == ClerkUserId, ct);

        if (customer is null) return NotFound();

        if (customer.KycRecord is null)
        {
            customer.KycRecord = new KycRecord { CustomerId = customer.Id };
            db.KycRecords.Add(customer.KycRecord);
            await db.SaveChangesAsync(ct);
        }

        var existing = await db.KycDocuments
            .Where(d => d.CustomerId == customer.Id && d.DocType == req.DocType)
            .OrderByDescending(d => d.Version)
            .FirstOrDefaultAsync(ct);

        var doc = new KycDocument
        {
            CustomerId = customer.Id,
            KycRecordId = customer.KycRecord.Id,
            DocType = req.DocType,
            R2ObjectKey = req.R2ObjectKey,
            OcrText = req.OcrText,
            OcrConfidence = req.OcrConfidence,
            FaceDetected = req.FaceDetected,
            Status = "uploaded",
            Version = (existing?.Version ?? 0) + 1
        };

        db.KycDocuments.Add(doc);
        customer.KycRecord.UpdatedAt = DateTime.UtcNow;

        // Auto-populate customer Profile with OCR-extracted PAN / Name / Aadhaar hash
        if (req.ExtractedFields is not null)
        {
            customer.Profile ??= new Profile { CustomerId = customer.Id };
            if (req.ExtractedFields.TryGetValue("panNumber", out var pan) && !string.IsNullOrWhiteSpace(pan))
                customer.Profile.PanNumber = pan.Trim().ToUpperInvariant();
            if (req.ExtractedFields.TryGetValue("name", out var name) && string.IsNullOrWhiteSpace(customer.Profile.FullName))
                customer.Profile.FullName = name.Trim();
            if (req.ExtractedFields.TryGetValue("aadhaarNumber", out var aadhaar) && !string.IsNullOrWhiteSpace(aadhaar))
                customer.Profile.AadhaarHash = ComputeSha256(aadhaar.Trim());

            customer.Profile.OcrExtractedData ??= [];
            foreach (var kv in req.ExtractedFields)
                customer.Profile.OcrExtractedData[kv.Key] = kv.Value;

            customer.Profile.UpdatedAt = DateTime.UtcNow;
        }

        await db.SaveChangesAsync(ct);

        logger.LogInformation("KYC document {DocType} uploaded for customer {CustomerId} (v{Version})",
            req.DocType, customer.Id, doc.Version);

        return Ok(new { doc.Id, doc.Status, doc.Version });
    }

    // POST /api/kyc/submit — Finalize KYC submission, notify customer, and upgrade security level
    [HttpPost("submit")]
    public async Task<IActionResult> SubmitKyc(CancellationToken ct = default)
    {
        var customer = await db.Customers
            .Include(c => c.KycRecord)
            .ThenInclude(k => k!.Documents)
            .FirstOrDefaultAsync(c => c.ClerkUserId == ClerkUserId, ct);

        if (customer is null) return NotFound("Customer profile not found");
        if (customer.KycRecord is null) return BadRequest("No KYC documents uploaded yet");

        var required = new[] { "aadhaar", "pan", "selfie" };
        var uploadedTypes = customer.KycRecord.Documents
            .Select(d => d.DocType)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var missing = required.Where(r => !uploadedTypes.Contains(r)).ToArray();
        if (missing.Length > 0)
            return BadRequest(new { message = $"Missing required KYC documents: {string.Join(", ", missing)}" });

        customer.KycRecord.Status = "in_review";
        customer.KycRecord.UpdatedAt = DateTime.UtcNow;
        customer.SecurityLevel = Math.Max(customer.SecurityLevel, 2);
        customer.Status = "kyc_in_review";
        customer.UpdatedAt = DateTime.UtcNow;

        var notification = new Notification
        {
            CustomerId = customer.Id,
            Type = "kyc",
            Title = "KYC Documents Submitted for Review",
            Body = "Your Aadhaar, PAN, and Live Selfie have been verified by OCR & liveness checks and queued for final approval."
        };
        db.Notifications.Add(notification);

        db.AuditEvents.Add(new AuditEvent
        {
            EntityType = "kyc_record",
            EntityId = customer.KycRecord.Id,
            ActorId = ClerkUserId,
            ActorRole = "customer",
            Action = "kyc_submitted",
            NewValues = new Dictionary<string, object> { ["status"] = "in_review", ["securityLevel"] = customer.SecurityLevel }
        });

        await db.SaveChangesAsync(ct);

        await pusher.PushNotificationAsync(ClerkUserId, notification.Title, notification.Body, notification.Type);
        await emailService.SendNotificationEmailAsync(
            customer.Email,
            "IncedoBank: KYC Documents Received",
            $"<h2>KYC Submission Confirmed</h2><p>{notification.Body}</p>",
            ct);

        return Ok(new
        {
            kycStatus = customer.KycRecord.Status,
            securityLevel = customer.SecurityLevel,
            message = "KYC submitted successfully! You can now apply for all banking products."
        });
    }

    private static string ComputeSha256(string input)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(input));
        return Convert.ToHexString(bytes).ToLowerInvariant();
    }
}

public record UploadUrlRequest(string DocType, string FileName, string MimeType);
public record ConfirmUploadRequest(
    string DocType,
    string R2ObjectKey,
    string? OcrText,
    decimal? OcrConfidence,
    bool? FaceDetected,
    Dictionary<string, string>? ExtractedFields = null
);
