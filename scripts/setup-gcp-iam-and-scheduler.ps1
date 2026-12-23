<#
.SYNOPSIS
  Idempotently provisions least-privilege GCP service accounts and the Cloud Scheduler
  trigger for the coop-maintenance Cloud Run Job.

.DESCRIPTION
  Run this once BEFORE deploying the updated cloudbuild.yaml so that coop-api-sa and
  coop-web-sa exist when Cloud Build runs `gcloud run deploy` / `gcloud run jobs deploy`.
  Re-run after the first deploy (if coop-maintenance did not exist yet) to bind
  roles/run.invoker for coop-scheduler-sa directly on the Cloud Run Job.
#>
param(
  [string]$ProjectId = "vmp-test-517517",
  [string]$CloudSqlProjectId = "vmp-test-517517",
  [string]$FirebaseProjectId = "thecoop-516021",
  [string]$Region = "us-west4",
  [string]$SchedulerLocation = "us-west4",
  [string]$MediaBucket = "coop-media-vmp-test-517517",
  [string]$MaintenanceJob = "coop-maintenance",
  [string]$SchedulerJobName = "coop-maintenance-schedule",
  [string]$Schedule = "*/15 * * * *",
  [string]$ApiSaName = "coop-api-sa",
  [string]$WebSaName = "coop-web-sa",
  [string]$SchedulerSaName = "coop-scheduler-sa"
)

$ErrorActionPreference = "Stop"

$ApiSaEmail = "$ApiSaName@$ProjectId.iam.gserviceaccount.com"
$WebSaEmail = "$WebSaName@$ProjectId.iam.gserviceaccount.com"
$SchedulerSaEmail = "$SchedulerSaName@$ProjectId.iam.gserviceaccount.com"

$ProjectNumber = (gcloud projects describe $ProjectId --format="value(projectNumber)").Trim()
$CloudBuildSaEmail = "$ProjectNumber@cloudbuild.gserviceaccount.com"
$ComputeDefaultSaEmail = "$ProjectNumber-compute@developer.gserviceaccount.com"

function Ensure-ServiceAccount {
  param(
    [string]$Name,
    [string]$DisplayName
  )
  $Email = "$Name@$ProjectId.iam.gserviceaccount.com"
  $exists = gcloud iam service-accounts list `
    --project=$ProjectId `
    --filter="email:$Email" `
    --format="value(email)"
  if (-not $exists) {
    Write-Host "Creating service account $Email..."
    gcloud iam service-accounts create $Name `
      --project=$ProjectId `
      --display-name="$DisplayName"
  } else {
    Write-Host "Service account $Email already exists."
  }
}

Write-Host "Enabling Cloud Scheduler and Identity Toolkit APIs in $ProjectId..."
gcloud services enable cloudscheduler.googleapis.com identitytoolkit.googleapis.com --project=$ProjectId

# 1. Create dedicated service accounts in the Cloud Run / Cloud Build project
Ensure-ServiceAccount -Name $ApiSaName -DisplayName "TheCoop API & Maintenance Job"
Ensure-ServiceAccount -Name $WebSaName -DisplayName "TheCoop Static Web Frontend"
Ensure-ServiceAccount -Name $SchedulerSaName -DisplayName "TheCoop Maintenance Scheduler"

# 2. Least-privilege IAM for coop-api-sa
Write-Host "Granting Vertex AI User in $ProjectId to $ApiSaEmail..."
gcloud projects add-iam-policy-binding $ProjectId `
  --member="serviceAccount:$ApiSaEmail" `
  --role="roles/aiplatform.user" `
  --quiet | Out-Null

Write-Host "Granting Firebase Auth Viewer in $FirebaseProjectId to $ApiSaEmail..."
gcloud projects add-iam-policy-binding $FirebaseProjectId `
  --member="serviceAccount:$ApiSaEmail" `
  --role="roles/firebaseauth.viewer" `
  --quiet | Out-Null

Write-Host "Granting Cloud SQL Client in $CloudSqlProjectId to $ApiSaEmail..."
gcloud projects add-iam-policy-binding $CloudSqlProjectId `
  --member="serviceAccount:$ApiSaEmail" `
  --role="roles/cloudsql.client" `
  --quiet | Out-Null

if ($CloudSqlProjectId -ne $ProjectId) {
  Write-Host "Granting Cloud SQL Client in $ProjectId to $ApiSaEmail..."
  gcloud projects add-iam-policy-binding $ProjectId `
    --member="serviceAccount:$ApiSaEmail" `
    --role="roles/cloudsql.client" `
    --quiet | Out-Null
}

Write-Host "Granting Secret Manager access on TheCoop secrets in $ProjectId to $ApiSaEmail..."
foreach ($secret in @("coop-database-url", "coop-stripe-secret-key", "coop-stripe-webhook-secret")) {
  gcloud secrets add-iam-policy-binding $secret `
    --project=$ProjectId `
    --member="serviceAccount:$ApiSaEmail" `
    --role="roles/secretmanager.secretAccessor" `
    --quiet | Out-Null
}

Write-Host "Granting GCS objectAdmin on gs://$MediaBucket to $ApiSaEmail..."
gcloud storage buckets add-iam-policy-binding "gs://$MediaBucket" `
  --member="serviceAccount:$ApiSaEmail" `
  --role="roles/storage.objectAdmin" `
  --quiet | Out-Null

# Configure CORS on the media bucket for both Cloud Run URL formats and local dev
$corsOrigins = @(
  "https://coop-web-$ProjectNumber.$Region.run.app",
  "http://localhost:3000"
)
$prevPrefCors = $ErrorActionPreference
$ErrorActionPreference = "Continue"
$legacyWebUrl = (gcloud run services describe coop-web --project=$ProjectId --region=$Region --format="value(status.url)" 2>$null).Trim()
$ErrorActionPreference = $prevPrefCors
if ($legacyWebUrl -and ($corsOrigins -notcontains $legacyWebUrl)) {
  $corsOrigins += $legacyWebUrl
}
$corsJson = ConvertTo-Json -Depth 4 -InputObject @(
  @{
    origin         = $corsOrigins
    method         = @("GET", "HEAD", "PUT", "OPTIONS")
    responseHeader = @("Content-Type", "ETag", "x-goog-resumable")
    maxAgeSeconds  = 3600
  }
)
$corsTempFile = Join-Path ([System.IO.Path]::GetTempPath()) "coop-media-cors-$ProjectId.json"
Set-Content -Path $corsTempFile -Value $corsJson -Encoding UTF8
try {
  Write-Host "Configuring GCS CORS on gs://$MediaBucket for origins: $($corsOrigins -join ', ')..."
  gcloud storage buckets update "gs://$MediaBucket" --cors-file="$corsTempFile" --quiet | Out-Null
} finally {
  Remove-Item -Path $corsTempFile -ErrorAction SilentlyContinue
}

# Required so coop-api-sa can sign V4 GCS upload URLs on Cloud Run without a JSON key file
Write-Host "Granting Service Account Token Creator on itself to $ApiSaEmail..."
gcloud iam service-accounts add-iam-policy-binding $ApiSaEmail `
  --project=$ProjectId `
  --member="serviceAccount:$ApiSaEmail" `
  --role="roles/iam.serviceAccountTokenCreator" `
  --quiet | Out-Null

# 3. Allow Cloud Build (legacy Cloud Build SA and default Compute SA) to deploy as these SAs
Write-Host "Allowing Cloud Build ($CloudBuildSaEmail and $ComputeDefaultSaEmail) to attach $ApiSaEmail and $WebSaEmail..."
foreach ($builderSa in @($CloudBuildSaEmail, $ComputeDefaultSaEmail)) {
  foreach ($targetSa in @($ApiSaEmail, $WebSaEmail)) {
    gcloud iam service-accounts add-iam-policy-binding $targetSa `
      --project=$ProjectId `
      --member="serviceAccount:$builderSa" `
      --role="roles/iam.serviceAccountUser" `
      --quiet | Out-Null
  }
}

# 4. Bind Cloud Scheduler SA to invoke the coop-maintenance Cloud Run Job (if already deployed)
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
gcloud run jobs describe $MaintenanceJob --project=$ProjectId --region=$Region --quiet 2>$null | Out-Null
$jobExists = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = $prevPref

if ($jobExists) {
  Write-Host "Granting roles/run.invoker on job $MaintenanceJob to $SchedulerSaEmail..."
  gcloud run jobs add-iam-policy-binding $MaintenanceJob `
    --project=$ProjectId `
    --region=$Region `
    --member="serviceAccount:$SchedulerSaEmail" `
    --role="roles/run.invoker" `
    --quiet | Out-Null
} else {
  Write-Warning "Cloud Run Job '$MaintenanceJob' does not exist yet in $ProjectId. Run Cloud Build first, then re-run this script to bind roles/run.invoker on the job."
}

# 5. Create or update the Cloud Scheduler HTTP trigger for the Cloud Run Job
$JobRunUri = "https://$Region-run.googleapis.com/apis/run.googleapis.com/v1/namespaces/$ProjectId/jobs/$MaintenanceJob`:run"
$prevPref = $ErrorActionPreference
$ErrorActionPreference = "Continue"
gcloud scheduler jobs describe $SchedulerJobName --project=$ProjectId --location=$SchedulerLocation --quiet 2>$null | Out-Null
$schedulerExists = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = $prevPref

if (-not $schedulerExists) {
  Write-Host "Creating Cloud Scheduler job $SchedulerJobName ($Schedule) in $ProjectId..."
  gcloud scheduler jobs create http $SchedulerJobName `
    --project=$ProjectId `
    --location=$SchedulerLocation `
    --schedule="$Schedule" `
    --uri="$JobRunUri" `
    --http-method=POST `
    --oauth-service-account-email="$SchedulerSaEmail" `
    --oauth-token-scope="https://www.googleapis.com/auth/cloud-platform"
} else {
  Write-Host "Updating Cloud Scheduler job $SchedulerJobName ($Schedule) in $ProjectId..."
  gcloud scheduler jobs update http $SchedulerJobName `
    --project=$ProjectId `
    --location=$SchedulerLocation `
    --schedule="$Schedule" `
    --uri="$JobRunUri" `
    --http-method=POST `
    --oauth-service-account-email="$SchedulerSaEmail" `
    --oauth-token-scope="https://www.googleapis.com/auth/cloud-platform"
}

Write-Host "GCP IAM & Scheduler setup complete for project $ProjectId."
