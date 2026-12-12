// Amazon S3 presigned uploads with a local filesystem fallback for development.

using Amazon.S3;
using Amazon.S3.Model;

namespace IncedoBank.API.Services.Storage;

public interface IStorageService
{
    bool IsS3Configured { get; }
    Task<string> GenerateUploadUrlAsync(string objectKey, string contentType, int expiryMinutes = 15, CancellationToken ct = default);
    Task<string> GenerateDownloadUrlAsync(string objectKey, int expiryMinutes = 60, CancellationToken ct = default);
    Task SaveLocalAsync(string objectKey, Stream stream, CancellationToken ct = default);
    Task DeleteObjectAsync(string objectKey, CancellationToken ct = default);
}

public class S3StorageService(
    IAmazonS3 s3Client,
    IConfiguration config,
    IWebHostEnvironment env,
    ILogger<S3StorageService> logger) : IStorageService
{
    private string BucketName => config["AWS:S3:BucketName"] ?? string.Empty;

    public bool IsS3Configured => !string.IsNullOrWhiteSpace(BucketName);

    public Task<string> GenerateUploadUrlAsync(
        string objectKey, string contentType, int expiryMinutes = 15, CancellationToken ct = default)
    {
        if (!IsS3Configured)
        {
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
        logger.LogDebug("Generated S3 upload URL for {ObjectKey}", objectKey);
        return Task.FromResult(url);
    }

    public Task<string> GenerateDownloadUrlAsync(
        string objectKey, int expiryMinutes = 60, CancellationToken ct = default)
    {
        if (!IsS3Configured)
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
        var normalizedBaseDir = Path.GetFullPath(baseDir) + Path.DirectorySeparatorChar;

        // Guard against directory traversal.
        if (!fullPath.StartsWith(normalizedBaseDir, StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("Invalid object key path.");

        Directory.CreateDirectory(Path.GetDirectoryName(fullPath)!);
        await using var fileStream = File.Create(fullPath);
        await stream.CopyToAsync(fileStream, ct);
        logger.LogInformation("Saved local KYC document to {Path}", fullPath);
    }

    public async Task DeleteObjectAsync(string objectKey, CancellationToken ct = default)
    {
        if (!IsS3Configured) return;
        await s3Client.DeleteObjectAsync(BucketName, objectKey, ct);
        logger.LogInformation("Deleted S3 object {ObjectKey}", objectKey);
    }
}
