"use client";

import { useState, useEffect } from "react";
import { useUser } from "@clerk/nextjs";
import { useApiClient } from "@/hooks/useApiClient";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";

interface UserProfileData {
  fullName: string;
  dob: string;
  gender: string;
  occupation: string;
  annualIncome: string;
  phone: string;
  addressLine1: string;
  city: string;
  state: string;
  pincode: string;
  panNumber: string;
  aadhaarStatus: string;
  securityLevel: number;
  kycStatus: string;
}

export default function ProfilePage() {
  const { user, isLoaded } = useUser();
  const { api } = useApiClient();
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [apiNotice, setApiNotice] = useState<string | null>(null);

  const [formData, setFormData] = useState<UserProfileData>({
    fullName: "",
    dob: "1996-08-15",
    gender: "Male",
    occupation: "Software Professional",
    annualIncome: "1200000",
    phone: "+91 98765 43210",
    addressLine1: "Flat 402, Green Valley Apartments",
    city: "Bengaluru",
    state: "Karnataka",
    pincode: "560100",
    panNumber: "",
    aadhaarStatus: "Pending KYC",
    securityLevel: 1,
    kycStatus: "not_started",
  });

  useEffect(() => {
    let mounted = true;

    (async () => {
      const clerkName = user
        ? user.fullName || `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || "Account Holder"
        : "";
      const clerkPhone = user?.primaryPhoneNumber?.phoneNumber || "";

      try {
        const res = await api.auth.getProfile();
        if (!mounted) return;
        const d = res.data;
        const p = d.profile;
        setFormData((prev) => ({
          ...prev,
          phone: d.phone || clerkPhone || prev.phone,
          securityLevel: d.securityLevel ?? prev.securityLevel,
          kycStatus: d.kycStatus ?? prev.kycStatus,
          fullName: p?.fullName || clerkName || prev.fullName,
          dob: p?.dob || prev.dob,
          gender: p?.gender || prev.gender,
          occupation: p?.occupation || prev.occupation,
          annualIncome: p?.annualIncome ? String(p.annualIncome) : prev.annualIncome,
          panNumber: p?.panNumber || prev.panNumber,
          aadhaarStatus: p?.hasAadhaar ? "Verified (SHA-256 Protected)" : "Pending KYC",
          addressLine1: p?.address?.line1 || prev.addressLine1,
          city: p?.address?.city || prev.city,
          state: p?.address?.state || prev.state,
          pincode: p?.address?.pincode || prev.pincode,
        }));
      } catch {
        if (!mounted || !user) return;
        setFormData((prev) => ({
          ...prev,
          fullName: prev.fullName || clerkName,
          phone: prev.phone || clerkPhone,
        }));
      }
    })();

    return () => {
      mounted = false;
    };
  }, [user, api]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSaveSuccess(false);
    setApiNotice(null);

    try {
      await api.auth.updateProfile({
        fullName: formData.fullName,
        dob: formData.dob || null,
        gender: formData.gender,
        occupation: formData.occupation,
        annualIncome: Number(formData.annualIncome) || null,
        address: {
          line1: formData.addressLine1,
          city: formData.city,
          state: formData.state,
          pincode: formData.pincode,
        },
      });
      setSaveSuccess(true);
    } catch {
      setApiNotice("Saved in local preview (connect .NET backend to persist to PostgreSQL).");
    } finally {
      setIsSaving(false);
      setIsEditing(false);
    }
  };

  if (!isLoaded) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-gray-900">Personal Profile</h1>
          <p className="text-sm text-gray-500 mt-1">
            Manage your personal identity, contact details, and KYC-verified banking credentials.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!isEditing ? (
            <Button onClick={() => setIsEditing(true)} variant="outline" className="border-blue-300 text-blue-700 hover:bg-blue-50">
              ✏️ Edit Details
            </Button>
          ) : (
            <Button onClick={() => setIsEditing(false)} variant="ghost" className="text-gray-500">
              Cancel
            </Button>
          )}
        </div>
      </div>

      {saveSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-4 py-3 rounded-xl flex items-center justify-between">
          <span>✓ Profile saved to PostgreSQL database successfully.</span>
          <button onClick={() => setSaveSuccess(false)} className="text-emerald-700 font-semibold text-xs hover:underline">
            Dismiss
          </button>
        </div>
      )}

      {apiNotice && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm px-4 py-3 rounded-xl">
          {apiNotice}
        </div>
      )}

      {/* Account Overview Card */}
      <Card className="border-gray-200 shadow-sm">
        <CardContent className="p-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-700 to-indigo-800 flex items-center justify-center text-white text-xl font-bold shadow-md">
                {user?.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={user.imageUrl} alt="Profile" className="w-full h-full rounded-2xl object-cover" />
                ) : (
                  formData.fullName.slice(0, 2).toUpperCase() || "IB"
                )}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold text-gray-900">{formData.fullName || "Customer"}</h2>
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs">
                    ✓ Active
                  </Badge>
                </div>
                <p className="text-sm text-gray-500">{user?.primaryEmailAddress?.emailAddress || "customer@incedobank.com"}</p>
                <p className="text-xs text-gray-400 mt-0.5">Account ID: {user?.id ? user.id.slice(0, 12) + "..." : "CUST-83921"}</p>
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-col items-end gap-2 text-right">
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-500 font-medium">Security Clearance:</span>
                <Badge className="bg-blue-600 hover:bg-blue-700 text-white text-xs">Level {formData.securityLevel} / 3</Badge>
              </div>
              <p className="text-xs text-gray-400 capitalize">
                KYC Status: <span className="font-semibold text-emerald-600">{formData.kycStatus.replace("_", " ")}</span>
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Form Details */}
      <form onSubmit={handleSave}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Card className="border-gray-200 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold text-gray-900">Personal Information</CardTitle>
              <CardDescription>Primary identification details</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="fullName" className="text-xs text-gray-600">Legal Full Name</Label>
                <Input
                  id="fullName"
                  name="fullName"
                  value={formData.fullName}
                  onChange={handleChange}
                  disabled={!isEditing}
                  className="bg-white disabled:bg-gray-50"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="dob" className="text-xs text-gray-600">Date of Birth</Label>
                  <Input
                    id="dob"
                    name="dob"
                    type="date"
                    value={formData.dob}
                    onChange={handleChange}
                    disabled={!isEditing}
                    className="bg-white disabled:bg-gray-50"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="gender" className="text-xs text-gray-600">Gender</Label>
                  <select
                    id="gender"
                    name="gender"
                    value={formData.gender}
                    onChange={handleChange}
                    disabled={!isEditing}
                    className="flex h-9 w-full rounded-md border border-input bg-white px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-gray-50"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="phone" className="text-xs text-gray-600">Phone Number (India)</Label>
                <Input
                  id="phone"
                  name="phone"
                  value={formData.phone}
                  onChange={handleChange}
                  disabled={!isEditing}
                  placeholder="+91 98765 43210"
                  className="bg-white disabled:bg-gray-50"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="occupation" className="text-xs text-gray-600">Occupation</Label>
                  <Input
                    id="occupation"
                    name="occupation"
                    value={formData.occupation}
                    onChange={handleChange}
                    disabled={!isEditing}
                    className="bg-white disabled:bg-gray-50"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="annualIncome" className="text-xs text-gray-600">Annual Income (₹)</Label>
                  <Input
                    id="annualIncome"
                    name="annualIncome"
                    type="number"
                    value={formData.annualIncome}
                    onChange={handleChange}
                    disabled={!isEditing}
                    className="bg-white disabled:bg-gray-50"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-gray-200 shadow-sm">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold text-gray-900">Communication & KYC Data</CardTitle>
              <CardDescription>Verified tax IDs & correspondence address</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="addressLine1" className="text-xs text-gray-600">Street Address</Label>
                <Input
                  id="addressLine1"
                  name="addressLine1"
                  value={formData.addressLine1}
                  onChange={handleChange}
                  disabled={!isEditing}
                  className="bg-white disabled:bg-gray-50"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="city" className="text-xs text-gray-600">City</Label>
                  <Input
                    id="city"
                    name="city"
                    value={formData.city}
                    onChange={handleChange}
                    disabled={!isEditing}
                    className="bg-white disabled:bg-gray-50"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="state" className="text-xs text-gray-600">State</Label>
                  <Input
                    id="state"
                    name="state"
                    value={formData.state}
                    onChange={handleChange}
                    disabled={!isEditing}
                    className="bg-white disabled:bg-gray-50"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pincode" className="text-xs text-gray-600">PIN Code</Label>
                  <Input
                    id="pincode"
                    name="pincode"
                    value={formData.pincode}
                    onChange={handleChange}
                    disabled={!isEditing}
                    className="bg-white disabled:bg-gray-50"
                  />
                </div>
              </div>

              <Separator className="my-2" />

              <div className="space-y-3">
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-gray-50 border border-gray-100">
                  <div>
                    <p className="text-xs font-semibold text-gray-800">PAN Card (Income Tax)</p>
                    <p className="text-xs text-gray-500 font-mono tracking-wider">
                      {formData.panNumber || "Not uploaded yet"}
                    </p>
                  </div>
                  <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs">
                    {formData.panNumber ? "OCR Verified" : "Pending"}
                  </Badge>
                </div>

                <div className="flex items-center justify-between p-2.5 rounded-lg bg-gray-50 border border-gray-100">
                  <div>
                    <p className="text-xs font-semibold text-gray-800">Aadhaar Identity</p>
                    <p className="text-xs text-gray-500 font-mono tracking-wider">XXXX-XXXX-••••</p>
                  </div>
                  <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 text-xs">
                    {formData.aadhaarStatus}
                  </Badge>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {isEditing && (
          <div className="mt-6 flex items-center justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => setIsEditing(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving} className="bg-blue-700 hover:bg-blue-800 text-white font-medium">
              {isSaving ? "Saving changes..." : "Save Profile"}
            </Button>
          </div>
        )}
      </form>
    </div>
  );
}
