// src/app/(customer)/apply/[product]/page.tsx
// Dynamic Product Application Engine + AI Eligibility Pre-Screener

"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useApiClient } from "@/hooks/useApiClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface SchemaField {
  name: string;
  type: "text" | "number" | "select";
  label: string;
  options?: (string | number)[];
  min?: number;
  max?: number;
  required?: boolean;
}

interface ProductConfig {
  id: string;
  code: string;
  name: string;
  description: string;
  slaHours: number;
  formSchema: { fields: SchemaField[] };
  eligibilityRules?: Record<string, unknown>;
}

interface EligibilityResult {
  score: number;
  recommendation: string;
  reasons: string[];
}

// Local fallback schemas matching backend/scripts/init.sql so the page works even before DB seeding
const FALLBACK_PRODUCTS: Record<string, ProductConfig> = {
  savings_account: {
    id: "fallback-savings",
    code: "savings_account",
    name: "Savings Account",
    description: "A basic savings account with competitive 4.5% p.a. interest rates.",
    slaHours: 24,
    formSchema: {
      fields: [
        { name: "account_type", type: "select", label: "Account Type", options: ["Individual", "Joint"], required: true },
        { name: "initial_deposit", type: "number", label: "Initial Deposit (₹)", min: 500, required: true },
        { name: "nominee_name", type: "text", label: "Nominee Name", required: false },
      ],
    },
    eligibilityRules: { min_age: 18, kyc_required: true },
  },
  credit_card: {
    id: "fallback-credit-card",
    code: "credit_card",
    name: "Credit Card",
    description: "Lifetime-free credit card with 2% cashback on all spends.",
    slaHours: 72,
    formSchema: {
      fields: [
        { name: "card_variant", type: "select", label: "Card Variant", options: ["Classic", "Gold", "Platinum"], required: true },
        { name: "credit_limit_requested", type: "number", label: "Requested Credit Limit (₹)", min: 10000, required: true },
        { name: "employer_name", type: "text", label: "Employer Name", required: true },
        { name: "monthly_income", type: "number", label: "Monthly Income (₹)", required: true },
      ],
    },
    eligibilityRules: { min_age: 21, min_income: 25000, kyc_required: true },
  },
  personal_loan: {
    id: "fallback-personal-loan",
    code: "personal_loan",
    name: "Personal Loan",
    description: "Instant personal loan up to ₹10 lakhs at 10.5% p.a.",
    slaHours: 48,
    formSchema: {
      fields: [
        { name: "loan_amount", type: "number", label: "Loan Amount (₹)", min: 10000, max: 1000000, required: true },
        { name: "tenure_months", type: "select", label: "Tenure (Months)", options: [12, 24, 36, 48, 60], required: true },
        { name: "purpose", type: "select", label: "Loan Purpose", options: ["Medical", "Education", "Travel", "Home Renovation", "Other"], required: true },
        { name: "monthly_income", type: "number", label: "Monthly Income (₹)", min: 15000, required: true },
      ],
    },
    eligibilityRules: { min_age: 21, min_income: 20000, kyc_required: true },
  },
  fixed_deposit: {
    id: "fallback-fixed-deposit",
    code: "fixed_deposit",
    name: "Fixed Deposit",
    description: "7.5% p.a. guaranteed interest on FDs from 7 days to 10 years.",
    slaHours: 24,
    formSchema: {
      fields: [
        { name: "deposit_amount", type: "number", label: "Deposit Amount (₹)", min: 1000, required: true },
        { name: "tenure_days", type: "number", label: "Tenure (Days)", min: 7, max: 3650, required: true },
        { name: "payout_frequency", type: "select", label: "Interest Payout", options: ["On Maturity", "Monthly", "Quarterly", "Annually"], required: true },
      ],
    },
    eligibilityRules: { min_age: 18, kyc_required: true },
  },
  home_loan: {
    id: "fallback-home-loan",
    code: "home_loan",
    name: "Home Loan",
    description: "Up to ₹5 crore home loan at 8.5% p.a. with 30-year tenure.",
    slaHours: 120,
    formSchema: {
      fields: [
        { name: "loan_amount", type: "number", label: "Loan Amount (₹)", min: 500000, required: true },
        { name: "property_type", type: "select", label: "Property Type", options: ["Under Construction", "Ready to Move", "Resale"], required: true },
        { name: "co_applicant_name", type: "text", label: "Co-Applicant Name (optional)", required: false },
        { name: "tenure_years", type: "number", label: "Tenure (Years)", min: 1, max: 30, required: true },
        { name: "monthly_income", type: "number", label: "Monthly Income (₹)", min: 30000, required: true },
      ],
    },
    eligibilityRules: { min_age: 21, min_income: 50000, kyc_required: true },
  },
  current_account: {
    id: "fallback-current-account",
    code: "current_account",
    name: "Current Account",
    description: "Zero-balance current account for businesses with unlimited transactions.",
    slaHours: 72,
    formSchema: {
      fields: [
        { name: "business_name", type: "text", label: "Business Name", required: true },
        { name: "business_type", type: "select", label: "Business Type", options: ["Proprietorship", "Partnership", "LLP", "Private Ltd", "Public Ltd"], required: true },
        { name: "gstin", type: "text", label: "GSTIN (Optional)", required: false },
        { name: "expected_monthly_turnover", type: "number", label: "Expected Monthly Turnover (₹)", required: true },
      ],
    },
    eligibilityRules: { min_age: 18, kyc_required: true },
  },
};

export default function ProductApplicationPage() {
  const params = useParams<{ product: string }>();
  const router = useRouter();
  const { api } = useApiClient();

  const slug = params?.product ?? "savings-account";
  const normalizedCode = slug.toLowerCase().replace(/-/g, "_");

  const [product, setProduct] = useState<ProductConfig | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string | number>>({});
  const [loading, setLoading] = useState(true);
  const [screening, setScreening] = useState(false);
  const [eligibility, setEligibility] = useState<EligibilityResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      setLoading(true);
      try {
        const res = await api.products.getByCode(slug);
        if (!mounted) return;
        const p = res.data;
        const parsedSchema =
          typeof p.formSchema === "string" ? JSON.parse(p.formSchema) : p.formSchema;
        setProduct({
          id: p.id,
          code: p.code,
          name: p.name,
          description: p.description,
          slaHours: p.slaHours,
          formSchema: parsedSchema?.fields ? parsedSchema : FALLBACK_PRODUCTS[normalizedCode]?.formSchema ?? { fields: [] },
          eligibilityRules: p.eligibilityRules,
        });
      } catch {
        if (!mounted) return;
        setProduct(FALLBACK_PRODUCTS[normalizedCode] ?? null);
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [api, slug, normalizedCode]);

  const handleFieldChange = (name: string, value: string | number) => {
    setFormValues((prev) => ({ ...prev, [name]: value }));
  };

  const handlePreScreen = async () => {
    if (!product) return;
    setScreening(true);
    setError(null);
    try {
      const targetId = product.id.startsWith("fallback-") ? product.code : product.id;
      const res = await api.products.screenEligibility(targetId, formValues);
      setEligibility(res.data);
    } catch {
      // Dynamic client fallback if backend API is unreachable
      const income = Number(formValues.monthly_income || 0);
      const deposit = Number(formValues.initial_deposit || formValues.deposit_amount || 0);
      const loan = Number(formValues.loan_amount || 0);
      let score = 74;
      const reasons = [`Evaluated ${product.name} form inputs locally (backend unreachable).`];
      if (income >= 50000) { score += 16; reasons.push(`Monthly income ₹${income.toLocaleString()} is strong.`); }
      else if (income >= 25000) { score += 10; reasons.push(`Monthly income ₹${income.toLocaleString()} meets baseline criteria.`); }
      if (deposit >= 10000) { score += 10; reasons.push(`Deposit of ₹${deposit.toLocaleString()} boosts eligibility.`); }
      if (loan > 500000 && income > 0 && loan > income * 36) { score -= 12; reasons.push("Loan-to-income ratio is elevated."); }
      score = Math.max(20, Math.min(96, score));
      setEligibility({
        score,
        recommendation: score >= 85 ? "highly_eligible" : score >= 65 ? "eligible" : "borderline",
        reasons,
      });
    } finally {
      setScreening(false);
    }
  };

  const handleSubmitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;
    setSubmitting(true);
    setError(null);

    try {
      if (product.id.startsWith("fallback-")) {
        throw new Error("Backend database is not connected yet. Start PostgreSQL & .NET API to persist applications.");
      }

      const createRes = await api.applications.create({
        productId: product.id,
        formData: formValues,
        aiEligibilityScore: eligibility?.score,
        aiEligibilityReason: eligibility?.reasons?.join(" "),
      });

      const appId = createRes.data.id;
      await api.applications.submit(appId);

      router.push("/dashboard?submitted=1");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to submit application. Please verify the .NET API is running."
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="max-w-xl mx-auto text-center py-16">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Product Not Found</h1>
        <p className="text-sm text-gray-500 mb-6">We could not find a banking product matching &ldquo;{slug}&rdquo;.</p>
        <Link href="/apply" className="bg-blue-700 text-white px-5 py-2.5 rounded-xl text-sm font-semibold">
          ← Back to Products
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center justify-between">
        <Link href="/apply" className="text-sm text-blue-600 hover:underline font-medium">
          ← Back to Banking Products
        </Link>
        <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200">
          Estimated SLA: {product.slaHours} hrs
        </Badge>
      </div>

      {/* Product Header */}
      <Card className="border-gray-200 shadow-sm">
        <CardHeader>
          <CardTitle className="text-2xl font-bold text-gray-900">{product.name}</CardTitle>
          <CardDescription>{product.description}</CardDescription>
        </CardHeader>
      </Card>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 text-sm p-4 rounded-xl">
          {error}
        </div>
      )}

      {/* Dynamic JSON-Schema Form */}
      <form onSubmit={handleSubmitApplication} className="space-y-6">
        <Card className="border-gray-200 shadow-sm">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold">Application Details</CardTitle>
            <CardDescription>Fields dynamically loaded from product schema</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {product.formSchema.fields.map((field) => (
              <div key={field.name} className="space-y-1.5">
                <Label htmlFor={field.name} className="text-xs font-medium text-gray-700">
                  {field.label} {field.required && <span className="text-red-500">*</span>}
                </Label>

                {field.type === "select" ? (
                  <select
                    id={field.name}
                    required={field.required}
                    value={formValues[field.name] ?? ""}
                    onChange={(e) => handleFieldChange(field.name, e.target.value)}
                    className="flex h-10 w-full rounded-md border border-input bg-white px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-blue-600"
                  >
                    <option value="">Select {field.label}...</option>
                    {field.options?.map((opt) => (
                      <option key={String(opt)} value={String(opt)}>
                        {String(opt)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    id={field.name}
                    type={field.type === "number" ? "number" : "text"}
                    min={field.min}
                    max={field.max}
                    required={field.required}
                    value={formValues[field.name] ?? ""}
                    onChange={(e) =>
                      handleFieldChange(
                        field.name,
                        field.type === "number" ? Number(e.target.value) : e.target.value
                      )
                    }
                    placeholder={`Enter ${field.label.toLowerCase()}`}
                    className="bg-white"
                  />
                )}
              </div>
            ))}
          </CardContent>
        </Card>

        {/* AI Eligibility Pre-Screener Card */}
        <Card className="border-indigo-200 bg-gradient-to-br from-indigo-50/60 to-blue-50/40 shadow-sm">
          <CardContent className="p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-indigo-950 text-sm flex items-center gap-2">
                  <span>✨</span> AI Eligibility Pre-Screener
                </h3>
                <p className="text-xs text-indigo-700 mt-0.5">
                  Check your approval probability before submitting — zero credit bureau impact.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={handlePreScreen}
                disabled={screening}
                className="border-indigo-300 text-indigo-800 bg-white hover:bg-indigo-50 cursor-pointer"
              >
                {screening ? "Analyzing Profile..." : "Check My Eligibility"}
              </Button>
            </div>

            {eligibility && (
              <div className="bg-white rounded-xl border border-indigo-100 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs text-gray-500">Approval Score</span>
                    <div className="text-2xl font-black text-indigo-700">{eligibility.score} / 100</div>
                  </div>
                  <Badge
                    className={`capitalize px-3 py-1 ${
                      eligibility.score >= 80
                        ? "bg-emerald-600 text-white"
                        : eligibility.score >= 60
                        ? "bg-blue-600 text-white"
                        : "bg-amber-600 text-white"
                    }`}
                  >
                    {eligibility.recommendation.replace("_", " ")}
                  </Badge>
                </div>
                <ul className="space-y-1 text-xs text-gray-600">
                  {eligibility.reasons.map((r, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-indigo-500 mt-0.5">•</span>
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        <Button
          type="submit"
          disabled={submitting}
          className="w-full h-12 bg-blue-700 hover:bg-blue-800 text-white font-bold text-base rounded-xl cursor-pointer"
        >
          {submitting ? "Submitting Application..." : `Submit ${product.name} Application →`}
        </Button>
      </form>
    </div>
  );
}
