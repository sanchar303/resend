# Resend Patch - Webhook Manager
# Windows PowerShell 5.1 and PowerShell 7+
# API keys and signing secrets are never written to the configuration JSON.

[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$script:ApiKey = $null
$script:DefaultEndpoint = 'https://resend-patch.pages.dev/api/webhooks/resend'
$script:DefaultEvents = @(
    'email.sent',
    'email.delivered',
    'email.delivery_delayed',
    'email.bounced',
    'email.complained',
    'email.failed',
    'email.opened',
    'email.clicked',
    'email.received'
)

function Write-Title {
    Clear-Host
    Write-Host 'RESEND PATCH - WEBHOOK MANAGER' -ForegroundColor Cyan
    Write-Host 'Manage webhook endpoints, signing secrets and delivery events.' -ForegroundColor Gray
    Write-Host ''
}

function Read-ApiKey {
    if ($script:ApiKey) { return }
    Write-Host 'A Resend Full Access API key is required for webhook management.' -ForegroundColor Yellow
    Write-Host 'The key is requested as a secure input and is not saved to disk.' -ForegroundColor Gray
    $secure = Read-Host 'Paste your Resend Full Access API key' -AsSecureString
    if (-not $secure -or $secure.Length -eq 0) { throw 'No API key was provided.' }
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try {
        $script:ApiKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr).Trim()
    }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
        $secure.Dispose()
    }
    $script:ApiKey = $script:ApiKey -replace '^Bearer\s+', ''
    if ($script:ApiKey -notmatch '^re_') { throw 'The key does not look like a Resend API key beginning with re_.' }
}

function Invoke-ResendApi {
    param(
        [Parameter(Mandatory = $true)][ValidateSet('GET','POST','PATCH','DELETE')][string]$Method,
        [Parameter(Mandatory = $true)][string]$Path,
        [object]$Body = $null
    )

    Read-ApiKey
    $uri = 'https://api.resend.com' + $Path
    $headers = @{ Authorization = 'Bearer ' + $script:ApiKey; Accept = 'application/json' }
    $params = @{ Method = $Method; Uri = $uri; Headers = $headers; ErrorAction = 'Stop' }
    if ($null -ne $Body) {
        $params.ContentType = 'application/json; charset=utf-8'
        $params.Body = ConvertTo-Json -InputObject $Body -Depth 30 -Compress
    }

    try {
        return Invoke-RestMethod @params
    }
    catch {
        $detail = $_.Exception.Message
        try {
            $response = $_.Exception.Response
            if ($response -and $response.GetResponseStream()) {
                $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
                $responseText = $reader.ReadToEnd()
                $reader.Dispose()
                if ($responseText) { $detail = $responseText }
            }
        }
        catch { }
        throw ('Resend API request failed: ' + $detail)
    }
}

function Get-ResponseData {
    param([object]$Response)
    if ($null -ne $Response -and $Response.PSObject.Properties.Name -contains 'data') {
        return $Response.data
    }
    return $Response
}

function Read-WebhookId {
    $id = Read-Host 'Webhook ID'
    if ([string]::IsNullOrWhiteSpace($id)) { throw 'Webhook ID is required.' }
    return $id.Trim()
}

function Read-EventList {
    $defaultText = $script:DefaultEvents -join ', '
    Write-Host ('Default events: ' + $defaultText) -ForegroundColor Gray
    $raw = Read-Host 'Events (comma-separated, Enter for defaults)'
    if ([string]::IsNullOrWhiteSpace($raw)) { return ,$script:DefaultEvents }
    $events = @($raw.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    if ($events.Count -eq 0) { throw 'At least one event type is required.' }
    return ,$events
}

function Save-WebhookMetadata {
    param([string]$Id, [string]$Endpoint, [string[]]$Events, [string]$Status)
    $metadata = [ordered]@{
        id = $Id
        endpoint = $Endpoint
        events = @($Events)
        status = $Status
        updated_at = (Get-Date).ToUniversalTime().ToString('o')
    }
    $path = Join-Path $PSScriptRoot 'resend-webhook-result.json'
    $metadata | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $path -Encoding UTF8
    Write-Host ('Metadata saved: ' + $path) -ForegroundColor DarkGray
}

function Show-SigningSecret {
    param([string]$Secret)
    if ([string]::IsNullOrWhiteSpace($Secret)) {
        Write-Host 'Resend did not return a signing secret. Open the webhook in Resend to retrieve or rotate it.' -ForegroundColor Yellow
        return
    }
    try {
        Set-Clipboard -Value $Secret
        Write-Host ''
        Write-Host 'The webhook signing secret has been copied to your clipboard.' -ForegroundColor Green
        Write-Host 'In Cloudflare Pages, add a Production Secret named RESEND_WEBHOOK_SECRET and paste it there.' -ForegroundColor Yellow
        Write-Host 'Do not put this value in GitHub, website JavaScript, or the metadata JSON.' -ForegroundColor Gray
    }
    catch {
        Write-Host ''
        Write-Host 'Copy this signing secret into Cloudflare as RESEND_WEBHOOK_SECRET:' -ForegroundColor Yellow
        Write-Host $Secret -ForegroundColor White
        Write-Host 'Do not put it in GitHub or website JavaScript.' -ForegroundColor Gray
    }
}

function Setup-WebsiteWebhook {
    Write-Host ''
    $endpoint = Read-Host ('Endpoint URL (Enter for ' + $script:DefaultEndpoint + ')')
    if ([string]::IsNullOrWhiteSpace($endpoint)) { $endpoint = $script:DefaultEndpoint }
    try {
        $uri = [Uri]$endpoint
        if ($uri.Scheme -ne 'https') { throw 'Webhook endpoint must use HTTPS.' }
    }
    catch { throw 'Enter a valid HTTPS endpoint URL.' }

    $events = Read-EventList
    $list = Invoke-ResendApi -Method GET -Path '/webhooks'
    $items = @(Get-ResponseData $list)
    $existing = $items | Where-Object { $_.endpoint -eq $endpoint } | Select-Object -First 1

    if ($existing) {
        Write-Host ('Found existing webhook: ' + $existing.id) -ForegroundColor Yellow
        $body = @{ endpoint = $endpoint; events = @($events); status = 'enabled' }
        $null = Invoke-ResendApi -Method PATCH -Path ('/webhooks/' + $existing.id) -Body $body
        $result = Invoke-ResendApi -Method POST -Path ('/webhooks/' + $existing.id + '/signing-secret/rotate')
        $data = Get-ResponseData $result
        $id = $existing.id
        $signingSecret = $data.signing_secret
        Write-Host 'Existing webhook updated and signing secret rotated.' -ForegroundColor Green
    }
    else {
        $body = @{ endpoint = $endpoint; events = @($events) }
        $result = Invoke-ResendApi -Method POST -Path '/webhooks' -Body $body
        $data = Get-ResponseData $result
        $id = $data.id
        $signingSecret = $data.signing_secret
        if (-not $id) { throw 'Resend did not return a webhook ID.' }
        Write-Host 'Webhook created successfully.' -ForegroundColor Green
    }

    Save-WebhookMetadata -Id $id -Endpoint $endpoint -Events $events -Status 'enabled'
    Show-SigningSecret -Secret $signingSecret
    Write-Host ('Webhook ID: ' + $id) -ForegroundColor Cyan
}

function List-Webhooks {
    $result = Invoke-ResendApi -Method GET -Path '/webhooks'
    $data = @(Get-ResponseData $result)
    if ($data.Count -eq 0) { Write-Host 'No webhooks found.' -ForegroundColor Yellow; return }
    $data | Select-Object id, endpoint, status, created_at, @{Name='events';Expression={($_.events -join ', ')}} | Format-List
}

function Retrieve-Webhook {
    $id = Read-WebhookId
    $result = Invoke-ResendApi -Method GET -Path ('/webhooks/' + $id)
    $data = Get-ResponseData $result
    $safe = [ordered]@{
        id = $data.id
        endpoint = $data.endpoint
        events = $data.events
        status = $data.status
        created_at = $data.created_at
    }
    [pscustomobject]$safe | Format-List
    if ($data.signing_secret) { Show-SigningSecret -Secret $data.signing_secret }
}

function Update-Webhook {
    $id = Read-WebhookId
    $endpoint = Read-Host 'New HTTPS endpoint URL (Enter to keep unchanged)'
    $eventsText = Read-Host 'Replace subscribed events? Enter to keep unchanged, or type yes'
    $status = Read-Host 'Status: enabled or disabled (Enter to keep unchanged)'
    $body = @{}
    if (-not [string]::IsNullOrWhiteSpace($endpoint)) {
        $uri = [Uri]$endpoint
        if ($uri.Scheme -ne 'https') { throw 'Webhook endpoint must use HTTPS.' }
        $body.endpoint = $endpoint
    }
    if ($eventsText -eq 'yes') { $body.events = @(Read-EventList) }
    if ($status -in @('enabled','disabled')) { $body.status = $status }
    if ($body.Count -eq 0) { Write-Host 'Nothing to update.' -ForegroundColor Yellow; return }
    $result = Invoke-ResendApi -Method PATCH -Path ('/webhooks/' + $id) -Body $body
    Get-ResponseData $result | Format-List
}

function Rotate-Secret {
    $id = Read-WebhookId
    $result = Invoke-ResendApi -Method POST -Path ('/webhooks/' + $id + '/signing-secret/rotate')
    $data = Get-ResponseData $result
    Show-SigningSecret -Secret $data.signing_secret
}

function List-WebhookEvents {
    $id = Read-WebhookId
    $limit = Read-Host 'Number of events (1-100, default 20)'
    if ([string]::IsNullOrWhiteSpace($limit)) { $limit = '20' }
    $n = 20
    if (-not [int]::TryParse($limit, [ref]$n) -or $n -lt 1 -or $n -gt 100) { throw 'Enter a number between 1 and 100.' }
    $result = Invoke-ResendApi -Method GET -Path ('/webhooks/' + $id + '/events?limit=' + $n)
    $data = @(Get-ResponseData $result)
    if ($data.Count -eq 0) { Write-Host 'No webhook events found.' -ForegroundColor Yellow; return }
    $data | Select-Object id, type, status, created_at | Format-Table -AutoSize
}

function Retrieve-WebhookEvent {
    $id = Read-WebhookId
    $eventId = Read-Host 'Event ID'
    if (-not $eventId) { throw 'Event ID is required.' }
    $result = Invoke-ResendApi -Method GET -Path ('/webhooks/' + $id + '/events/' + $eventId)
    Get-ResponseData $result | ConvertTo-Json -Depth 20
}

function List-WebhookAttempts {
    $id = Read-WebhookId
    $eventId = Read-Host 'Event ID'
    if (-not $eventId) { throw 'Event ID is required.' }
    $result = Invoke-ResendApi -Method GET -Path ('/webhooks/' + $id + '/events/' + $eventId + '/attempts?limit=50')
    $data = @(Get-ResponseData $result)
    if ($data.Count -eq 0) { Write-Host 'No attempts found.' -ForegroundColor Yellow; return }
    $data | Format-List
}

function Replay-WebhookEvent {
    $id = Read-WebhookId
    $eventId = Read-Host 'Event ID to replay'
    if (-not $eventId) { throw 'Event ID is required.' }
    $confirm = Read-Host ('Replay event ' + $eventId + '? Type YES to confirm')
    if ($confirm -cne 'YES') { Write-Host 'Replay cancelled.' -ForegroundColor Yellow; return }
    $result = Invoke-ResendApi -Method POST -Path ('/webhooks/' + $id + '/events/' + $eventId + '/replay')
    Get-ResponseData $result | Format-List
}

function Delete-Webhook {
    $id = Read-WebhookId
    $confirm = Read-Host ('Permanently delete webhook ' + $id + '? Type DELETE to confirm')
    if ($confirm -cne 'DELETE') { Write-Host 'Deletion cancelled.' -ForegroundColor Yellow; return }
    $result = Invoke-ResendApi -Method DELETE -Path ('/webhooks/' + $id)
    Write-Host 'Delete request completed.' -ForegroundColor Green
    Get-ResponseData $result | Format-List
}

try {
    do {
        Write-Title
        Write-Host '1. Set up this website (create/update and rotate signing secret)'
        Write-Host '2. List webhooks'
        Write-Host '3. Retrieve webhook details'
        Write-Host '4. Update a webhook'
        Write-Host '5. Rotate signing secret'
        Write-Host '6. List webhook events'
        Write-Host '7. Retrieve a webhook event'
        Write-Host '8. List delivery attempts'
        Write-Host '9. Replay a webhook event'
        Write-Host '10. Delete a webhook'
        Write-Host '0. Exit'
        Write-Host ''
        $choice = Read-Host 'Choose an action'
        try {
            switch ($choice) {
                '1' { Setup-WebsiteWebhook }
                '2' { List-Webhooks }
                '3' { Retrieve-Webhook }
                '4' { Update-Webhook }
                '5' { Rotate-Secret }
                '6' { List-WebhookEvents }
                '7' { Retrieve-WebhookEvent }
                '8' { List-WebhookAttempts }
                '9' { Replay-WebhookEvent }
                '10' { Delete-Webhook }
                '0' { break }
                default { Write-Host 'Choose a listed action.' -ForegroundColor Yellow }
            }
        }
        catch {
            Write-Host ''
            Write-Host $_.Exception.Message -ForegroundColor Red
        }
        if ($choice -ne '0') { Write-Host ''; [void](Read-Host 'Press Enter to return to the menu') }
    } while ($choice -ne '0')
}
finally {
    $script:ApiKey = $null
}
