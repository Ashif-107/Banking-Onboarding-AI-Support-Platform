// Controllers/ProductsController.cs
// Banking product catalog & AI eligibility pre-screening

using IncedoBank.API.Infrastructure.Persistence;
using IncedoBank.API.Services.AI;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;

namespace IncedoBank.API.Controllers;

[ApiController]
[Route("api/products")]
public class ProductsController(
    AppDbContext db,
    IGroqService groq) : ControllerBase
{
    private string ClerkUserId => User.FindFirstValue("sub") ?? User.FindFirstValue(ClaimTypes.NameIdentifier) ?? "";

    // GET /api/products — List all active products
    [HttpGet]
    [AllowAnonymous]
    public async Task<IActionResult> GetAll(CancellationToken ct = default)
    {
        var products = await db.Products
            .Where(p => p.IsActive)
            .OrderBy(p => p.Name)
            .Select(p => new
            {
                p.Id,
                p.Code,
                p.Name,
                p.Description,
                p.FormSchema,
                p.EligibilityRules,
                p.SlaHours
            })
            .ToListAsync(ct);

        return Ok(products);
    }

    // GET /api/products/{id}
    [HttpGet("{id:guid}")]
    [AllowAnonymous]
    public async Task<IActionResult> GetById(Guid id, CancellationToken ct = default)
    {
        var product = await db.Products.FindAsync([id], ct);
        if (product is null || !product.IsActive) return NotFound();

        return Ok(product);
    }

    // GET /api/products/by-code/{code} — supports both "savings-account" and "savings_account"
    [HttpGet("by-code/{code}")]
    [AllowAnonymous]
    public async Task<IActionResult> GetByCode(string code, CancellationToken ct = default)
    {
        var normalized = code.Trim().ToLowerInvariant().Replace("-", "_");
        var product = await db.Products
            .FirstOrDefaultAsync(p => p.IsActive && p.Code == normalized, ct);

        if (product is null) return NotFound();
        return Ok(product);
    }

    // POST /api/products/{idOrCode}/screen — AI Eligibility Pre-Screener (0 Credit Enquiries)
    [HttpPost("{idOrCode}/screen")]
    [Authorize]
    public async Task<IActionResult> ScreenEligibility(
        string idOrCode,
        [FromBody] ScreenEligibilityRequest req,
        CancellationToken ct = default)
    {
        var normalized = idOrCode.Trim().ToLowerInvariant().Replace("-", "_");
        var product = Guid.TryParse(idOrCode, out var guidId)
            ? await db.Products.FindAsync([guidId], ct)
            : await db.Products.FirstOrDefaultAsync(p => p.Code == normalized, ct);

        if (product is null) return NotFound();

        var customer = await db.Customers
            .Include(c => c.Profile)
            .Include(c => c.KycRecord)
            .FirstOrDefaultAsync(c => c.ClerkUserId == ClerkUserId, ct);

        var profilePayload = new Dictionary<string, object?>
        {
            ["kyc_verified"] = customer?.SecurityLevel >= 2 || customer?.KycRecord?.Status is "in_review" or "approved",
            ["annualIncome"] = customer?.Profile?.AnnualIncome,
            ["occupation"] = customer?.Profile?.Occupation,
            ["submittedForm"] = req.ProfileData
        };

        var result = await groq.ScreenEligibilityAsync(
            product.Name,
            profilePayload,
            (object?)product.EligibilityRules ?? new Dictionary<string, object>(),
            ct
        );

        return Ok(result);
    }
}

public record ScreenEligibilityRequest(object? ProfileData);
