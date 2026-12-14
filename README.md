<div align="center">
  <h1>🏦 INC Bank  (Banking-Onboarding-AI-Support-Platform)</h1>
  <p>
    <strong>Secure Digital Banking Onboarding Platform + AI Support Agent Cockpit</strong>
  </p>
  <p>
    Next.js 16 · .NET 8 · PostgreSQL (<code>pgvector</code>) · Redis · Clerk · Groq AI · Hugging Face · AWS (ECS, EC2, ECR, RDS, S3)
  </p>
  <p>
    <img src="https://img.shields.io/badge/Frontend-Next.js%2016-black?logo=next.js" alt="Next.js" />
    <img src="https://img.shields.io/badge/Backend-.NET%208%20API-512BD4?logo=dotnet" alt=".NET 8" />
    <img src="https://img.shields.io/badge/Database-PostgreSQL%20%2B%20pgvector-336791?logo=postgresql" alt="PostgreSQL" />
    <img src="https://img.shields.io/badge/Cloud-AWS%20(ap--southeast--2)-FF9900?logo=amazonwebservices" alt="AWS" />
    <img src="https://img.shields.io/badge/AI-Groq%20Llama%203.3%20%26%20RoBERTa-orange" alt="AI" />
  </p>
</div>

---

## ✨ Features

### 1. Customer Banking Portal
* **Authentication & Auto-Sync:** Clerk-powered sign-up/sign-in with automatic PostgreSQL customer & profile synchronization.
* **Smart KYC Verification (`/kyc`):**
  * **In-Browser OCR (`Tesseract.js`):** Extracts PAN, Aadhaar, Name, and DOB locally in the browser with zero server AI cost and auto-fills the user's profile (storing Aadhaar strictly as a SHA-256 hash).
  * **Live Selfie Capture (`react-webcam`):** Real-time webcam modal with face-framing guide for selfie liveness verification.
  * **Private S3 Upload:** Direct browser-to-S3 uploads via short-lived pre-signed URLs (with automatic local fallback in dev).
* **6 Banking Products & Dynamic Form Engine (`/apply`, `/apply/[product]`):**
  * **Savings Account**, **Credit Card**, **Personal Loan**, **Fixed Deposit**, **Home Loan**, and **Current Account**.
  * Forms are rendered dynamically from JSON schemas stored in PostgreSQL.
* **AI Eligibility Pre-Screener:** Checks approval probability (`0–100`) and tailored reasons before submitting—with zero credit bureau impact.
* **Live Application Tracking & PDFs (`/dashboard`):**
  * 3-stage **Visual Journey Map** (*Document Verification → Risk & Credit Check → Final Approval*) with SLA countdowns.
  * Real-time status & alert updates via **SignalR WebSockets**.
  * Downloadable **Approval Certificates** & **Actionable Rejection Reports** generated via **QuestPDF**.
* **Notification Center (`/notifications`) & Profile (`/profile`):** Filterable live notifications, masked tax IDs, and editable correspondence/income details.
* **Customer Support Portal (`/support`):** Raise support tickets and receive real-time specialist replies.

### 2. AI Support Agent Cockpit
* **Live Agent Cockpit (`/agent/cockpit`):** Priority ticket metrics, high churn-risk customer alerts, and pending KYC/application review badges.
* **Filterable Ticket Queue (`/agent/tickets`):** Search and filter tickets (`Open`, `In Progress`, `Resolved`), prioritized by predicted churn risk.
* **AI Ticket Workspace (`/agent/tickets/[id]`):**
  * **Ticket Summarization (`Groq Llama 3.3 70B`):** Condenses multi-line complaints into a clear summary with auto-tags and a `1–10` complexity score.
  * **Sentiment, Emotions & Churn Risk (`Hugging Face RoBERTa`):** Visualizes 6 emotions (`Anger`, `Fear`, `Sadness`, `Joy`, `Neutral`) and computes a `0–100%` churn risk meter.
  * **3-Tone Policy-Grounded Responses:** Generates **Empathetic**, **Formal**, and **Concise** reply drafts grounded in banking policy chunks (`policy_chunks`), with one-click editing and sending.
  * **One-Click Next-Best Actions (NBA):** Ranked recommendations (*Escalate*, *Offer Fee Waiver*, *Schedule Callback*, *Retention Offer*, *Send KYC Guide*) executed in one click and recorded in `nba_action_logs` + `audit_events`.
* **Agent Analytics & Review Console (`/agent/analytics`):** Interactive Recharts sentiment/resolution charts plus direct **KYC & Product Application Approval** queues.

---

## 📸 Screenshots


| Customer Dashboard & Journey Tracker | KYC OCR & Live Selfie Capture |
|---|---|
| ![Customer Dashboard](docs/screenshots/customer-dashboard.png) | ![KYC Verification](docs/screenshots/kyc-verification.png) |

| Dynamic Product Apply & AI Pre-Screener | Notification Center |
|---|---|
| ![Product Application](docs/screenshots/product-application.png) | ![Notifications](docs/screenshots/notification.png) |

| AI Agent Cockpit & Ticket Queue | AI Ticket Workspace (Summary, Sentiment & NBA) |
|---|---|
| ![Agent Cockpit](docs/screenshots/agent-cockpit.png) | ![AI Ticket Workspace](docs/screenshots/agent-workspace.png) |

| AI Agent Cockpit Analytics  |
![Agent Analytics](docs/screenshots/agent-analytics.png) 

---

## ☁️ AWS Architecture 

INC Bank is deployed on AWS using a container-based architecture. All application containers run on an **EC2** host orchestrated by **ECS**, backed by managed **RDS PostgreSQL (`pgvector`)** and private **S3** storage.

![AWS Architecture](docs/screenshots/AWS_arch.png) 

### 1. AWS Services Used

| # | Service | Role in INC Bank |
|---|---|---|
| 1 | **Amazon EC2** | Virtual server (`t3.small`, Amazon Linux 2023) hosting our ECS container tasks. |
| 2 | **Amazon ECS** | Orchestrates and runs the **Next.js frontend**, **.NET 8 API**, and **Redis** Docker containers. |
| 3 | **Amazon ECR** | Private Docker image registry storing built frontend and backend images pulled by ECS. |
| 4 | **Amazon RDS** | Managed **PostgreSQL + `pgvector`** database storing customers, profiles, KYC metadata, products, applications, tickets, notifications, and audit logs. |
| 5 | **Amazon S3** | Private object storage for uploaded KYC documents; the .NET API issues short-lived pre-signed URLs for direct browser uploads. |
| 6 | **AWS Systems Manager (Parameter Store)** | Securely stores secrets and configuration (RDS connection string, Redis password, Clerk keys, Groq & Hugging Face API keys). |
| 7 | **AWS IAM** | Enforces least-privilege permissions with dedicated roles for EC2, ECS task execution, and the backend API (S3 & SSM access). |
| 8 | **Amazon CloudWatch** | Collects centralized container logs from the backend, frontend, and Redis for monitoring and debugging. |
| 9 | **Amazon VPC & Security Groups** | Isolates EC2 and RDS inside a private network while restricting inbound/outbound ports strictly to required traffic. |
| 10 | **Elastic IP** | Assigns a static public IP address to the EC2 host so our custom domain always resolves reliably. |

### 2. Supporting Technologies Used Alongside AWS

| Technology | Purpose |
|---|---|
| **Docker** | Packages the Next.js frontend and .NET 8 backend into portable production containers |
| **Caddy** | Reverse proxy routing HTTPS traffic and managing automatic TLS certificates |
| **Redis** | Caching and temporary session/rate-limit storage |
| **PostgreSQL (`pgvector`)** | Core relational database and vector/policy storage |
| **.NET 8 (ASP.NET Core)** | Backend REST API, SignalR WebSockets, QuestPDF generator & AI orchestrator |
| **Next.js 16 (React)** | Customer Banking Portal and AI Agent Cockpit frontend |
| **Clerk** | User authentication, session management, and JWT verification |
| **Name.com** | Domain registration and DNS records pointing to the AWS Elastic IP |

---

## 🤖 AI & ML Stack

| Capability | Technology / Model | Where It Runs |
|---|---|---|
| **Ticket Summarization & 3-Tone Drafts** | **Groq API** (`llama-3.3-70b-versatile`) + rule fallback | .NET Backend (`GroqService`) |
| **Eligibility Pre-Screening** | **Groq API** (`llama-3.3-70b-versatile`) + rule fallback | .NET Backend (`ProductsController`) |
| **Sentiment & Emotion Analysis** | **Hugging Face** (`RoBERTa` + `DistilRoBERTa`) + heuristic fallback | .NET Backend (`SentimentService`) |
| **Next-Best Actions (NBA)** | Custom weighted rule engine + audit logger | .NET Backend (`NBAService`) |
| **Document OCR** | **Tesseract.js** | Client Browser (zero server cost) |

---

---

## 🚀 Quick Start (Local Development)

### 1. Start PostgreSQL & Redis
```bash
docker-compose up -d
```

### 2. Run the .NET 8 Backend
```bash
cd backend/IncedoBank.API
cp appsettings.json appsettings.Development.json
# Add your Clerk Authority/Issuer/JwksUrl (and optional Groq / HuggingFace / Resend keys)
dotnet restore
dotnet run
# API listening on http://localhost:5000 (Health check: /health)
```

### 3. Run the Next.js Frontend
```bash
cd frontend
cp .env.local.example .env.local
# Add your Clerk Publishable & Secret keys
pnpm install
pnpm dev
# App running at http://localhost:3000
```

