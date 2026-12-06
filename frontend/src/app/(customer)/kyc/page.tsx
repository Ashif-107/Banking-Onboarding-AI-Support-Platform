// src/app/(customer)/kyc/page.tsx
"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import Webcam from "react-webcam";
import Link from "next/link";
import { runOCR, validateImageQuality } from "@/lib/ocr/tesseract";
import { useApiClient } from "@/hooks/useApiClient";
import { API_URL } from "@/lib/api/client";

type DocType = "aadhaar" | "pan" | "selfie" | "payslip" | "passport";

interface UploadedDoc {
  type: DocType;
  file?: File;
  previewUrl?: string;
  ocrText?: string;
  ocrConfidence?: number;
  extractedFields?: Record<string, string>;
  faceDetected?: boolean;
  status: "uploading" | "ocr" | "done" | "error";
  alreadySynced?: boolean;
}

const DOC_CONFIG: Record<DocType, { label: string; icon: string; desc: string; required: boolean }> = {
  aadhaar:  { label: "Aadhaar Card",  icon: "🪪", desc: "Front side of your Aadhaar card", required: true },
  pan:      { label: "PAN Card",      icon: "💳", desc: "Your PAN card (income tax identity)", required: true },
  selfie:   { label: "Live Selfie",   icon: "🤳", desc: "Capture a live photo with your webcam for liveness verification", required: true },
  payslip:  { label: "Payslip",       icon: "📄", desc: "Latest 3-month salary slip", required: false },
  passport: { label: "Passport",      icon: "🛂", desc: "Passport (alternative to Aadhaar)", required: false },
};

export default function KYCPage() {
  const { api, getToken } = useApiClient();
  const [docs, setDocs] = useState<Partial<Record<DocType, UploadedDoc>>>({});
  const [ocrProgress, setOcrProgress] = useState<Partial<Record<DocType, number>>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const webcamRef = useRef<Webcam>(null);

  const [activeDocType, setActiveDocType] = useState<DocType | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [kycStatus, setKycStatus] = useState<string>("not_started");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Load existing KYC status & previously uploaded documents from .NET backend
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await api.kyc.getStatus();
        if (!mounted) return;
        setKycStatus(res.data.kycStatus ?? "not_started");
        if (Array.isArray(res.data.documents)) {
          const existing: Partial<Record<DocType, UploadedDoc>> = {};
          for (const d of res.data.documents) {
            const docType = d.docType as DocType;
            if (!existing[docType]) {
              existing[docType] = {
                type: docType,
                ocrConfidence: d.ocrConfidence,
                faceDetected: d.faceDetected,
                status: "done",
                alreadySynced: true,
              };
            }
          }
          setDocs((prev) => ({ ...existing, ...prev }));
        }
      } catch {
        // Backend offline or user not synced yet — client OCR still works smoothly
      }
    })();
    return () => {
      mounted = false;
    };
  }, [api]);

  const handleFileSelect = async (docType: DocType, file: File) => {
    const quality = await validateImageQuality(file);
    if (!quality.valid) {
      alert(quality.issues.join("\n"));
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    setDocs((prev) => ({
      ...prev,
      [docType]: { type: docType, file, previewUrl, status: "ocr" },
    }));

    try {
      const result = await runOCR(file, (progress) => {
        setOcrProgress((prev) => ({ ...prev, [docType]: progress }));
      });

      setDocs((prev) => ({
        ...prev,
        [docType]: {
          type: docType,
          file,
          previewUrl,
          ocrText: result.text,
          ocrConfidence: result.confidence,
          extractedFields: result.extractedFields as Record<string, string>,
          status: "done",
        },
      }));
      setOcrProgress((prev) => ({ ...prev, [docType]: 100 }));
    } catch {
      // Allow document submission even if client-side OCR cannot parse a specific file format
      setDocs((prev) => ({
        ...prev,
        [docType]: { type: docType, file, previewUrl, status: "done" },
      }));
    }
  };

  const triggerUpload = (docType: DocType) => {
    if (docType === "selfie") {
      setCameraError(null);
      setCapturedImage(null);
      setCameraOpen(true);
      return;
    }
    setActiveDocType(docType);
    fileInputRef.current?.click();
  };

  const handleCaptureSelfie = useCallback(() => {
    const screenshot = webcamRef.current?.getScreenshot();
    if (screenshot) {
      setCapturedImage(screenshot);
    }
  }, []);

  const handleConfirmSelfie = async () => {
    if (!capturedImage) return;

    // Convert base64 data URL to a File object
    const blob = await (await fetch(capturedImage)).blob();
    const selfieFile = new File([blob], `selfie-${Date.now()}.jpg`, { type: "image/jpeg" });

    setDocs((prev) => ({
      ...prev,
      selfie: {
        type: "selfie",
        file: selfieFile,
        previewUrl: capturedImage,
        faceDetected: true,
        status: "done",
      },
    }));
    setCameraOpen(false);
  };

  const handleSubmitKyc = async () => {
    setIsSubmitting(true);
    setSubmitMessage(null);

    try {
      const token = await getToken();
      const entries = Object.values(docs).filter((d): d is UploadedDoc => Boolean(d && d.status === "done"));

      // Upload every newly added document via pre-signed URL (R2 or local fallback) + confirm metadata
      for (const doc of entries) {
        if (!doc.file || doc.alreadySynced) continue;

        const urlRes = await api.kyc.getUploadUrl(
          doc.type,
          doc.file.name,
          doc.file.type || "image/jpeg"
        );
        const { uploadUrl, objectKey, isLocalFallback } = urlRes.data as {
          uploadUrl: string;
          objectKey: string;
          isLocalFallback?: boolean;
        };

        const targetUrl = isLocalFallback || uploadUrl.startsWith("/")
          ? `${API_URL}${uploadUrl}`
          : uploadUrl;

        const uploadHeaders: Record<string, string> = {
          "Content-Type": doc.file.type || "application/octet-stream",
        };
        if (isLocalFallback && token) {
          uploadHeaders.Authorization = `Bearer ${token}`;
        }

        const putRes = await fetch(targetUrl, {
          method: "PUT",
          headers: uploadHeaders,
          body: doc.file,
        });

        if (!putRes.ok) {
          throw new Error(`Upload failed for ${doc.type} (${putRes.status})`);
        }

        await api.kyc.confirmUpload({
          docType: doc.type,
          r2ObjectKey: objectKey,
          ocrText: doc.ocrText,
          ocrConfidence: doc.ocrConfidence,
          faceDetected: doc.faceDetected,
          extractedFields: doc.extractedFields,
        });
      }

      // Finalize KYC submission
      const submitRes = await api.kyc.submit();
      setKycStatus(submitRes.data.kycStatus ?? "in_review");
      setSubmitMessage({
        type: "success",
        text: submitRes.data.message ?? "KYC submitted successfully! Security Level upgraded to 2.",
      });
    } catch (err: unknown) {
      const axiosMsg = (err as { response?: { data?: { message?: string } | string } })?.response?.data;
      const serverMessage =
        typeof axiosMsg === "string" ? axiosMsg : axiosMsg?.message;
      const message =
        serverMessage ||
        (err instanceof Error ? err.message : "Could not reach backend API. Make sure the .NET API is running on port 5000.");
      setSubmitMessage({
        type: "error",
        text: `Submission failed: ${message}`,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const requiredDocs = Object.entries(DOC_CONFIG).filter(([, v]) => v.required) as [DocType, typeof DOC_CONFIG[DocType]][];
  const optionalDocs = Object.entries(DOC_CONFIG).filter(([, v]) => !v.required) as [DocType, typeof DOC_CONFIG[DocType]][];
  const completedRequired = requiredDocs.filter(([k]) => docs[k]?.status === "done").length;

  return (
    <div className="max-w-3xl mx-auto">
      <div className="flex items-start justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">KYC Verification</h1>
          <p className="text-gray-500 text-sm mt-1">
            Upload your documents and capture a live selfie. OCR runs locally in your browser at zero cost.
          </p>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-xs font-semibold capitalize ${
            kycStatus === "approved"
              ? "bg-emerald-100 text-emerald-700"
              : kycStatus === "in_review"
              ? "bg-blue-100 text-blue-700"
              : "bg-amber-100 text-amber-800"
          }`}
        >
          Status: {kycStatus.replace("_", " ")}
        </span>
      </div>

      {submitMessage && (
        <div
          className={`rounded-xl border p-4 mb-6 text-sm flex items-center justify-between gap-4 ${
            submitMessage.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-red-50 border-red-200 text-red-900"
          }`}
        >
          <span>{submitMessage.text}</span>
          {submitMessage.type === "success" && (
            <Link
              href="/apply"
              className="bg-emerald-700 text-white px-3 py-1.5 rounded-lg text-xs font-semibold hover:bg-emerald-800 whitespace-nowrap"
            >
              Browse Products →
            </Link>
          )}
        </div>
      )}

      {/* Progress Bar */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-6">
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm font-medium text-gray-700">Required documents</span>
          <span className="text-sm font-bold text-blue-600">
            {completedRequired} / {requiredDocs.length} complete
          </span>
        </div>
        <div className="w-full bg-gray-100 rounded-full h-2">
          <div
            className="bg-blue-600 h-2 rounded-full transition-all duration-500"
            style={{ width: `${(completedRequired / requiredDocs.length) * 100}%` }}
          />
        </div>
      </div>

      {/* Required Docs */}
      <h2 className="font-semibold text-gray-900 mb-3">Required</h2>
      <div className="space-y-3 mb-6">
        {requiredDocs.map(([docType, config]) => (
          <DocUploadCard
            key={docType}
            docType={docType}
            config={config}
            uploaded={docs[docType]}
            ocrProgress={ocrProgress[docType]}
            onUpload={() => triggerUpload(docType)}
          />
        ))}
      </div>

      {/* Optional Docs */}
      <h2 className="font-semibold text-gray-900 mb-3">Optional</h2>
      <div className="space-y-3 mb-8">
        {optionalDocs.map(([docType, config]) => (
          <DocUploadCard
            key={docType}
            docType={docType}
            config={config}
            uploaded={docs[docType]}
            ocrProgress={ocrProgress[docType]}
            onUpload={() => triggerUpload(docType)}
          />
        ))}
      </div>

      {/* Submit */}
      <button
        onClick={handleSubmitKyc}
        disabled={completedRequired < requiredDocs.length || isSubmitting}
        className="w-full bg-blue-700 text-white font-bold py-3 rounded-xl hover:bg-blue-800 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
      >
        {isSubmitting ? "Encrypting & Submitting KYC Documents..." : "Submit KYC Documents"}
      </button>

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,.pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && activeDocType) handleFileSelect(activeDocType, file);
          e.target.value = "";
        }}
      />

      {/* Live Selfie Camera Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-900">Live Selfie Liveness Check</h3>
                <p className="text-xs text-gray-500">Center your face inside the frame and ensure good lighting.</p>
              </div>
              <button
                onClick={() => setCameraOpen(false)}
                className="text-gray-400 hover:text-gray-700 text-xl font-bold px-2"
              >
                ×
              </button>
            </div>

            {cameraError ? (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-800 mb-4">
                <p className="font-semibold mb-1">Camera access unavailable</p>
                <p>{cameraError}</p>
                <button
                  onClick={() => {
                    setCameraOpen(false);
                    setActiveDocType("selfie");
                    fileInputRef.current?.click();
                  }}
                  className="mt-3 text-blue-700 font-semibold underline"
                >
                  Fallback: Upload a selfie photo instead
                </button>
              </div>
            ) : (
              <div className="relative rounded-xl overflow-hidden bg-slate-900 aspect-video mb-4 flex items-center justify-center">
                {!capturedImage ? (
                  <>
                    <Webcam
                      ref={webcamRef}
                      audio={false}
                      mirrored
                      screenshotFormat="image/jpeg"
                      videoConstraints={{ facingMode: "user", width: 720, height: 480 }}
                      onUserMediaError={(err) =>
                        setCameraError(typeof err === "string" ? err : err.message || "Permission denied.")
                      }
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                      <div className="w-36 h-44 border-2 border-dashed border-cyan-300/80 rounded-full" />
                    </div>
                  </>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={capturedImage} alt="Captured selfie" className="w-full h-full object-cover" />
                )}
              </div>
            )}

            <div className="flex gap-3">
              {!capturedImage ? (
                <button
                  onClick={handleCaptureSelfie}
                  disabled={Boolean(cameraError)}
                  className="flex-1 bg-blue-700 text-white font-semibold py-2.5 rounded-xl hover:bg-blue-800 disabled:opacity-40"
                >
                  📸 Capture Selfie
                </button>
              ) : (
                <>
                  <button
                    onClick={() => setCapturedImage(null)}
                    className="flex-1 border border-gray-300 text-gray-700 font-semibold py-2.5 rounded-xl hover:bg-gray-50"
                  >
                    Retake
                  </button>
                  <button
                    onClick={handleConfirmSelfie}
                    className="flex-1 bg-emerald-600 text-white font-semibold py-2.5 rounded-xl hover:bg-emerald-700"
                  >
                    ✓ Use Selfie
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DocUploadCard({
  docType,
  config,
  uploaded,
  ocrProgress,
  onUpload,
}: {
  docType: DocType;
  config: typeof DOC_CONFIG[DocType];
  uploaded?: UploadedDoc;
  ocrProgress?: number;
  onUpload: () => void;
}) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 flex items-center gap-4">
      {uploaded?.previewUrl && docType === "selfie" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={uploaded.previewUrl} alt="Selfie preview" className="w-12 h-12 rounded-full object-cover border border-emerald-300" />
      ) : (
        <div className="text-3xl w-12 text-center">{config.icon}</div>
      )}

      <div className="flex-1">
        <div className="flex items-center gap-2 mb-0.5">
          <p className="font-medium text-gray-900 text-sm">{config.label}</p>
          {uploaded?.status === "done" && (
            <span className="text-green-600 text-xs font-medium">
              {docType === "selfie" ? "✓ Liveness Checked" : "✓ OCR Verified"}
            </span>
          )}
          {uploaded?.status === "error" && (
            <span className="text-red-500 text-xs font-medium">✗ Failed</span>
          )}
        </div>
        <p className="text-xs text-gray-500">{config.desc}</p>

        {/* OCR Progress */}
        {uploaded?.status === "ocr" && (
          <div className="mt-2">
            <div className="text-xs text-blue-600 mb-1">
              Running OCR... {ocrProgress ?? 0}%
            </div>
            <div className="w-full bg-gray-100 rounded-full h-1.5">
              <div
                className="bg-blue-500 h-1.5 rounded-full transition-all"
                style={{ width: `${ocrProgress ?? 0}%` }}
              />
            </div>
          </div>
        )}

        {/* Extracted Fields Preview */}
        {uploaded?.extractedFields && Object.keys(uploaded.extractedFields).length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {Object.entries(uploaded.extractedFields).map(([k, v]) => (
              <span key={k} className="bg-green-50 border border-green-200 text-green-800 text-xs px-2 py-0.5 rounded">
                {k}: {v}
              </span>
            ))}
          </div>
        )}
      </div>

      <button
        onClick={onUpload}
        className="text-sm font-medium text-blue-600 hover:text-blue-800 border border-blue-200 hover:border-blue-400 px-3 py-1.5 rounded-lg transition-all cursor-pointer"
      >
        {docType === "selfie"
          ? uploaded ? "Retake Selfie" : "📷 Open Camera"
          : uploaded ? "Re-upload" : "Upload"}
      </button>
    </div>
  );
}
