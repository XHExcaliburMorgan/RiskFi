$ErrorActionPreference = "Stop"

$root = "F:\soft\NewORE"
$logPath = Join-Path $root "serve.log"
"" | Set-Content -Path $logPath -Encoding UTF8

function Write-Log {
  param([string]$Message)
  Add-Content -Path $logPath -Value ("[{0}] {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Message)
}

$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add("http://127.0.0.1:8080/")
$listener.Start()
Write-Log "Server started."

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    try {
      $requestPath = $context.Request.Url.AbsolutePath.TrimStart("/")
      if ([string]::IsNullOrWhiteSpace($requestPath)) {
        $requestPath = "index.html"
      }

      $safePath = $requestPath.Replace("/", "\")
      $fullPath = Join-Path $root $safePath
      Write-Log "Request: $requestPath -> $fullPath"

      if (-not (Test-Path $fullPath -PathType Leaf)) {
        $context.Response.StatusCode = 404
        $buffer = [System.Text.Encoding]::UTF8.GetBytes("Not Found")
        $context.Response.OutputStream.Write($buffer, 0, $buffer.Length)
        $context.Response.Close()
        Write-Log "404: $requestPath"
        continue
      }

      $extension = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
      $contentType = switch ($extension) {
        ".html" { "text/html; charset=utf-8" }
        ".css" { "text/css; charset=utf-8" }
        ".js" { "application/javascript; charset=utf-8" }
        default { "application/octet-stream" }
      }

      $bytes = [System.IO.File]::ReadAllBytes($fullPath)
      $context.Response.StatusCode = 200
      $context.Response.ContentType = $contentType
      $context.Response.SendChunked = $true
      if ($context.Request.HttpMethod -ne "HEAD") {
        $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
      }
      $context.Response.OutputStream.Close()
      $context.Response.Close()
      Write-Log "200: $requestPath"
    }
    catch {
      Write-Log ("Request error: " + $_.Exception.Message)
      try {
        $context.Response.StatusCode = 500
        $buffer = [System.Text.Encoding]::UTF8.GetBytes("Internal Server Error")
        $context.Response.OutputStream.Write($buffer, 0, $buffer.Length)
        $context.Response.OutputStream.Close()
        $context.Response.Close()
      }
      catch {
        Write-Log ("Response close error: " + $_.Exception.Message)
      }
    }
  }
}
finally {
  Write-Log "Server stopping."
  $listener.Stop()
  $listener.Close()
}
