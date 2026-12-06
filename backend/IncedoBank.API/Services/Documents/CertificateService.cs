// Services/Documents/CertificateService.cs
// Generates Approval Certificates and Actionable Rejection Reports as PDFs using QuestPDF (free, OSS)

using IncedoBank.API.Domain;
using QuestPDF.Fluent;
using QuestPDF.Helpers;
using QuestPDF.Infrastructure;

namespace IncedoBank.API.Services.Documents;

public interface ICertificateService
{
    byte[] GenerateApplicationReport(Application application, Customer customer);
}

public class CertificateService : ICertificateService
{
    static CertificateService()
    {
        // QuestPDF Community License is completely free for projects/orgs under $1M annual revenue
        QuestPDF.Settings.License = LicenseType.Community;
    }

    public byte[] GenerateApplicationReport(Application application, Customer customer)
    {
        var isApproved = application.Status.Equals("approved", StringComparison.OrdinalIgnoreCase);
        var accentColor = isApproved ? Colors.Green.Darken2 : Colors.Red.Darken2;
        var title = isApproved ? "OFFICIAL PRODUCT APPROVAL CERTIFICATE" : "APPLICATION DECISION & REMEDIATION REPORT";
        var customerName = customer.Profile?.FullName ?? customer.Email;
        var productName = application.Product?.Name ?? "Banking Product";

        return Document.Create(container =>
        {
            container.Page(page =>
            {
                page.Size(PageSizes.A4);
                page.Margin(40);
                page.PageColor(Colors.White);
                page.DefaultTextStyle(x => x.FontSize(11).FontColor(Colors.Grey.Darken3));

                page.Header().Row(row =>
                {
                    row.RelativeItem().Column(col =>
                    {
                        col.Item().Text("INCEDOBANK DIGITAL SUITE").FontSize(18).Bold().FontColor(Colors.Blue.Darken3);
                        col.Item().Text("100% Digital Banking & AI Financial Services").FontSize(9).FontColor(Colors.Grey.Medium);
                    });

                    row.ConstantItem(140).AlignRight().Column(col =>
                    {
                        col.Item().Text($"Ref: {application.Id.ToString()[..8].ToUpper()}").FontSize(9).SemiBold();
                        col.Item().Text($"Date: {DateTime.UtcNow:dd MMM yyyy}").FontSize(9).FontColor(Colors.Grey.Medium);
                    });
                });

                page.Content().PaddingVertical(25).Column(col =>
                {
                    col.Spacing(14);

                    col.Item().BorderBottom(2).BorderColor(accentColor).PaddingBottom(8)
                        .Text(title).FontSize(15).Bold().FontColor(accentColor);

                    col.Item().Text($"Dear {customerName},").FontSize(12).SemiBold();

                    if (isApproved)
                    {
                        col.Item().Text(
                            $"Congratulations! Following verification of your KYC profile and application criteria, " +
                            $"your application for {productName} has been officially APPROVED.");
                    }
                    else
                    {
                        col.Item().Text(
                            $"Thank you for applying for {productName} with IncedoBank. At this time, your application " +
                            $"could not be approved. Please review the actionable guidance below so you can re-apply.");
                    }

                    // Summary box
                    col.Item().Background(Colors.Grey.Lighten4).Padding(14).Column(box =>
                    {
                        box.Spacing(6);
                        box.Item().Text("Application Summary").Bold().FontSize(12).FontColor(Colors.Blue.Darken3);
                        box.Item().Text($"Applicant Email: {customer.Email}");
                        box.Item().Text($"Product: {productName}");
                        box.Item().Text($"Application ID: {application.Id}");
                        box.Item().Text($"Current Status: {application.Status.ToUpperInvariant()}");
                        if (application.AiEligibilityScore.HasValue)
                            box.Item().Text($"AI Pre-Screening Score: {application.AiEligibilityScore}/100");
                        box.Item().Text($"Submitted On: {(application.SubmittedAt ?? application.CreatedAt):dd MMM yyyy HH:mm} UTC");
                    });

                    if (!isApproved)
                    {
                        col.Item().Background(Colors.Red.Lighten5).Padding(14).Column(box =>
                        {
                            box.Spacing(6);
                            box.Item().Text("Reason & Next Steps to Re-Apply").Bold().FontColor(Colors.Red.Darken2);
                            box.Item().Text(application.RejectionReason ?? "Eligibility thresholds or KYC verification criteria were not met.");
                            box.Item().Text("• Ensure your PAN and Aadhaar documents are clearly legible on the KYC page.");
                            box.Item().Text("• Update your occupation and annual income details on your Profile page.");
                            box.Item().Text("• Use the AI Eligibility Pre-Screener before submitting a fresh application.");
                        });
                    }
                    else
                    {
                        col.Item().Background(Colors.Green.Lighten5).Padding(14).Column(box =>
                        {
                            box.Spacing(6);
                            box.Item().Text("What Happens Next").Bold().FontColor(Colors.Green.Darken2);
                            box.Item().Text("• Your digital account / product welcome kit is now active in your Dashboard.");
                            box.Item().Text("• Security Clearance Level has been verified for digital banking access.");
                            box.Item().Text("• Reach out to 24/7 AI Support anytime from your portal.");
                        });
                    }
                });

                page.Footer().AlignCenter().Text(x =>
                {
                    x.Span("Generated automatically by IncedoBank Document Engine (QuestPDF) · ");
                    x.Span($"Document ID {application.Id.ToString()[..8]}").FontColor(Colors.Grey.Medium);
                });
            });
        }).GeneratePdf();
    }
}
