# IncedoBank: ECS on EC2 deployment guide

This guide deploys the Next.js frontend and .NET API to ECS on one EC2 host, stores KYC documents in private S3, uses RDS PostgreSQL, and runs Redis as an ECS container on the EC2 host. It does not create an Application Load Balancer.

## Architecture

```mermaid
flowchart LR
    Browser --> DNS[Your domain]
    DNS --> Caddy[Caddy HTTPS proxy on EC2]
    Caddy --> Next[Next.js ECS task :3000]
    Caddy --> API[.NET ECS task :8080]
    API --> RDS[(Private RDS PostgreSQL + pgvector)]
    API --> Redis[Redis ECS task :6379]
    API --> S3[(Private S3 KYC bucket)]
    Browser -. short-lived upload URL .-> S3
    ECR[Amazon ECR] --> Next
    ECR --> API
```

The single EC2 instance is a development/demo setup and a single point of failure. A `t3.small` has limited memory; if the frontend, API, and Redis tasks exhaust it, use a larger instance and recheck the cost estimate. RDS and S3 are separate from the EC2 host, so their data survives an instance replacement.

AWS credits offset eligible charges; they are temporary and do not cap usage. Use the AWS Pricing Calculator and set billing alerts before creating resources. The figures previously discussed were planning estimates, not a guaranteed two-month price.

## 1. Select the region and set a budget

1. Sign in to the AWS Console and select **Asia Pacific (Mumbai), `ap-south-1`** in the top navigation.
2. Open **Billing and Cost Management → Budgets → Create budget**.
3. Create a monthly cost budget and add alerts around **$50, $75, and $90**. These alerts notify you; they do not automatically stop resources.
4. Do not create a NAT Gateway or load balancer for this small trial. The EC2 instance will be in a public subnet for outbound access and will accept public traffic only on ports 80 and 443.

## 2. Create the private KYC S3 bucket

1. Open **S3 → Buckets → Create bucket**. Choose a globally unique name such as `incedobank-kyc-<random-suffix>` and the Mumbai region.
2. Keep **Block all public access** enabled. Keep ACLs disabled and default encryption enabled.
3. After the app domain is known, open the bucket's **Permissions → Cross-origin resource sharing (CORS)** and use this rule, replacing the origin with the exact HTTPS site origin:

   ```json
   [
     {
       "AllowedHeaders": ["*"],
       "AllowedMethods": ["PUT", "GET", "HEAD"],
       "AllowedOrigins": ["https://app.example.com"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3000
     }
   ]
   ```

4. The browser uploads using a short-lived URL from the API. Do not make the bucket public.

## 3. Create PostgreSQL in RDS

1. Open **RDS → Databases → Create database**. Choose **Standard create**, **PostgreSQL**, and a supported PostgreSQL 16 version.
2. Choose a small Single-AZ class (start with `db.t4g.micro` if it is offered in your account/region), a small storage volume, and turn off storage autoscaling for this trial.
3. Set **Public access** to **No**. Keep the database in the same VPC as the ECS EC2 instance. Give it a clear name such as `incedobank` and create a database named `incedobank`.
4. Save the database username and password in **Systems Manager → Parameter Store** as a `SecureString`, for example `/incedobank/prod/postgres-connection`. Store a complete Npgsql connection string there, using the endpoint shown on the RDS database page.
5. When the database is available, its security group should allow inbound TCP **5432 only from the ECS EC2 instance security group**.

Amazon RDS PostgreSQL supports `pgvector`, which this project uses. The project does not run its schema initialization in Production: apply [`backend/scripts/init.sql`](backend/scripts/init.sql) once after creating the DB. It creates the tables, enables `vector`, and inserts the starter products.

To apply that file without making RDS public, use Session Manager port forwarding through the EC2 instance. The EC2 instance needs the `AmazonSSMManagedInstanceCore` role policy and SSM access. With the AWS CLI and Session Manager plugin installed, start a tunnel in PowerShell:

```powershell
aws ssm start-session `
  --target i-REPLACE_WITH_EC2_INSTANCE_ID `
  --document-name AWS-StartPortForwardingSessionToRemoteHost `
  --parameters 'host=["REPLACE_WITH_RDS_ENDPOINT"],portNumber=["5432"],localPortNumber=["15432"]' `
  --region ap-south-1
```

Keep that terminal open. In a second terminal with `psql` installed, run:

```powershell
psql -h 127.0.0.1 -p 15432 -U incedo_admin -d incedobank -W -f backend/scripts/init.sql
```

Enter the database password when prompted. If your DB username differs, replace `incedo_admin`.

## 4. Create the EC2 and ECS roles

Create or select these roles in **IAM → Roles**. The ECS cluster wizard may create the EC2 container-instance role for you.

- **EC2 container instance role:** ECS container-instance permissions, plus `AmazonSSMManagedInstanceCore` so you can use Session Manager.
- **ECS task execution role:** trust `ecs-tasks.amazonaws.com`; attach `AmazonECSTaskExecutionRolePolicy` so ECS can pull from ECR and send logs to CloudWatch. Add narrowly scoped `ssm:GetParameters` and `kms:Decrypt` permissions for the Parameter Store secrets used by the task definitions.
- **API task role:** trust `ecs-tasks.amazonaws.com`; allow only the required S3 actions on your bucket's `kyc/*` object prefix. The API uses this role to sign upload/download URLs. Do not create AWS access keys for the container.

Example API task-role permissions (replace the bucket name):

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject", "s3:DeleteObject"],
      "Resource": "arn:aws:s3:::incedobank-kyc-REPLACE/kyc/*"
    }
  ]
}
```

## 5. Create the EC2 security group and ECS cluster

1. In **EC2 → Security Groups**, create a security group for the ECS host in your selected VPC.
2. Add inbound rules for HTTP **80** and HTTPS **443** from `0.0.0.0/0` (and `::/0` if using IPv6). Do not open 3000, 5432, 6379, or 8080 publicly. Use Session Manager instead of opening SSH.
3. Open **ECS → Clusters → Create cluster**. Name it `incedobank` and select EC2/self-managed instance capacity.
4. Create the Auto Scaling group through the cluster wizard: ECS-optimized Amazon Linux, x86_64, On-Demand `t3.small`, minimum/desired/maximum instances all **1**, root volume around 20 GiB, same VPC and public subnet, and the security group from step 2. Select the EC2 role from step 4.
5. Wait until the cluster shows one registered container instance. ECS cluster creation and EC2 capacity are separate concepts: the cluster is the group; the EC2 instance is what actually runs the containers.

## 6. Create ECR repositories and push the images

In **ECR → Private registry → Repositories**, create `incedo-frontend` and `incedo-api` in `ap-south-1`.

Your local AWS CLI must be signed in to the same AWS account. Prefer AWS IAM Identity Center/SSO or another temporary profile. This sign-in is for your local terminal to push images; it is not copied into the app. Do not use the AWS root account's access keys.

From the repository root in PowerShell, set the account and registry, then sign Docker into ECR:

```powershell
$Region = "ap-south-1"
$AccountId = (aws sts get-caller-identity --query Account --output text).Trim()
$Registry = "$AccountId.dkr.ecr.$Region.amazonaws.com"
aws ecr get-login-password --region $Region | docker login --username AWS --password-stdin $Registry
```

Build and push the frontend. The API URL is intentionally blank so browser calls use the same HTTPS domain and Caddy routes `/api` and `/hubs` to the API. The Clerk publishable key is public; the Clerk secret key is not used at build time.

```powershell
docker build -f frontend/Dockerfile `
  --build-arg "NEXT_PUBLIC_API_URL=" `
  --build-arg "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_REPLACE_ME" `
  -t "$Registry/incedo-frontend:v1" ./frontend
docker push "$Registry/incedo-frontend:v1"
```

Build and push the API:

```powershell
docker build -f backend/IncedoBank.API/Dockerfile `
  -t "$Registry/incedo-api:v1" backend/IncedoBank.API
docker push "$Registry/incedo-api:v1"
```

Repeat with a new image tag (for example `v2`) when you deploy code changes, then select that tag in the next ECS task-definition revision.

## 7. Store runtime secrets in Parameter Store

In **Systems Manager → Parameter Store**, create SecureString parameters for:

- `/incedobank/prod/postgres-connection`
- `/incedobank/prod/redis-password`
- `/incedobank/prod/clerk-secret-key`
- `/incedobank/prod/groq-api-key`
- `/incedobank/prod/huggingface-api-key`
- `/incedobank/prod/resend-api-key`

The API also needs non-secret configuration values from the existing appsettings: Clerk authority, issuer, JWKS URL, AWS region, and S3 bucket name. Enter those as normal environment variables in the API task definition. ECS injects SecureString values at task start; secrets are not in the image or source.

## 8. Create task definitions and services

Create three Linux/EC2 task definitions in **ECS → Task definitions**. For this one-host demo, set **Network mode: host**. This lets Caddy and the frontend/API containers communicate through `127.0.0.1`. Host networking uses fixed ports, so keep exactly one task of each service on the single EC2 instance.

### Redis task

- Image: `redis:7-alpine`
- Port mapping: container/host port **6379**, TCP
- Memory limit: around **128 MiB**
- Add a `REDIS_PASSWORD` secret from Parameter Store.
- Command: `sh -c 'exec redis-server --requirepass "$REDIS_PASSWORD" --maxmemory 128mb --maxmemory-policy allkeys-lru'`
- No persistent volume is needed for a cache.

Create the Redis ECS service first, desired count **1**, with no load balancer.

### API task

- Image: the `incedo-api:v1` ECR image
- Port mapping: container/host port **8080**, TCP
- Task role: the API S3 role from step 4
- Execution role: the ECS task execution role
- Environment:
  - `ASPNETCORE_ENVIRONMENT=Production`
  - `AWS__Region=ap-south-1`
  - `AWS__S3__BucketName=<your-private-bucket-name>`
  - `Clerk__Authority`, `Clerk__Issuer`, and `Clerk__JwksUrl` from the Clerk dashboard
- Secrets:
  - `ConnectionStrings__DefaultConnection` from the RDS connection-string parameter
  - `ConnectionStrings__Redis` with value `localhost:6379,password=<redis-password>`
  - `Groq__ApiKey`, `HuggingFace__ApiKey`, `Resend__ApiKey`
- The image includes an HTTP health check at `/health` on port 8080.

Create the API service after Redis, desired count **1**, no load balancer.

### Frontend task

- Image: the `incedo-frontend:v1` ECR image
- Port mapping: container/host port **3000**, TCP
- Execution role: ECS task execution role
- Environment: `API_INTERNAL_URL=http://127.0.0.1:8080`
- Secret: `CLERK_SECRET_KEY` from Parameter Store
- The public Clerk publishable key was supplied while building the image.

Create the frontend service, desired count **1**, no load balancer. For all three services, use a deployment setting that permits stopping the old task before starting its replacement (minimum healthy percent 0, maximum percent 100). With one EC2 host and fixed host ports, ECS cannot run old and new copies on the same port at once, so deployments can have a short interruption.

## 9. Give the instance a stable address and configure HTTPS

1. In **EC2 → Elastic IP addresses**, allocate one address and associate it with the ECS EC2 instance. This gives DNS a stable address; public IPv4 addresses incur a charge.
2. At your domain provider, create an `A` record for the app hostname pointing to that address. A domain is required for Caddy to obtain a trusted HTTPS certificate. Domain registration may cost extra.
3. In **EC2 → Instances → Connect → Session Manager**, open a shell on the container host. If Session Manager is unavailable, check the EC2 role and instance egress.
4. Create Caddy's config and persistent certificate directories:

   ```bash
   sudo mkdir -p /opt/caddy/data /opt/caddy/config
   sudo tee /opt/caddy/Caddyfile >/dev/null <<'EOF'
   app.example.com {
       encode gzip zstd
       @backend path /api/* /hubs/* /health
       reverse_proxy @backend 127.0.0.1:8080
       reverse_proxy 127.0.0.1:3000
   }
   EOF
   ```

5. Replace `app.example.com` with your hostname, then start Caddy on the host network:

   ```bash
   sudo docker run -d --name incedo-caddy --restart unless-stopped --network host \
     -v /opt/caddy/Caddyfile:/etc/caddy/Caddyfile:ro \
     -v /opt/caddy/data:/data \
     -v /opt/caddy/config:/config caddy:2
   ```

Caddy obtains and renews HTTPS certificates. It proxies `/api/*`, `/hubs/*` (SignalR/WebSockets), and `/health` to .NET; other requests go to Next.js. The app's production API calls are same-origin, so no API CORS wildcard is needed.

## 10. Verify the deployment

1. In ECS, confirm the cluster has one EC2 container instance and all three services show one running task.
2. Open `https://app.example.com/health`. The API health response should be healthy for both PostgreSQL and Redis.
3. Sign in through Clerk. The Clerk application must allow your hostname.
4. Upload a test KYC document and confirm it appears under the `kyc/` prefix in the private S3 bucket.
5. Check CloudWatch log groups for the frontend, API, and Redis tasks if a task fails to start.

## 11. Keep the trial within the credit

- Check Billing and Cost Management during the first day and weekly after that. A budget alert is not an automatic shutdown.
- Keep the cluster at one EC2 instance and one task per service. Do not enable multi-AZ RDS, NAT Gateway, load balancer, or automatic EC2 scale-out for this trial.
- If memory is tight, move up from `t3.small`; recalculate first because the larger EC2 size may use the two-month credit faster.
- To stop compute charges at the end, set the ECS services' desired counts to 0 and scale the EC2 Auto Scaling group to 0. RDS, EBS, S3, snapshots, and allocated IPs can continue to incur charges until separately deleted. Keep a database snapshot/export and S3 files if you need the data later.
