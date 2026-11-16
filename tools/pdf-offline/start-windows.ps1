# AutoTax PDF Windows offline HTTP server, built into Windows PowerShell 5.1+.
# No Python, Node.js, Internet, IIS, or admin permissions required at runtime.
param([int]$Port = 8080)
$ErrorActionPreference = 'Stop'
if ($Port -lt 1 -or $Port -gt 65535) { throw "Invalid port: $Port" }
$root = [System.IO.Path]::GetFullPath($PSScriptRoot)
$prefix = $root.TrimEnd([char]'\') + [System.IO.Path]::DirectorySeparatorChar
$mime = @{
 '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'
 '.mjs'='text/javascript; charset=utf-8'; '.json'='application/json; charset=utf-8'
 '.wasm'='application/wasm'; '.gz'='application/gzip'; '.bcmap'='application/octet-stream'
 '.pdf'='application/pdf'; '.png'='image/png'; '.jpg'='image/jpeg'
 '.jpeg'='image/jpeg'; '.svg'='image/svg+xml'; '.css'='text/css; charset=utf-8'
 '.woff'='font/woff'; '.woff2'='font/woff2'; '.ttf'='font/ttf'; '.txt'='text/plain; charset=utf-8'
}
$server = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
try { $server.Start() }
catch { Write-Host "Port $Port is already in use. Close the other instance or choose a different port."; exit 1 }
Write-Host "AutoTax PDF Offline Windows: http://127.0.0.1:$Port/"
Write-Host "Files stay on this PC. Press Ctrl+C to stop."
try { Start-Process "http://127.0.0.1:$Port/" | Out-Null } catch {}
try {
 while ($true) {
  $client = $server.AcceptTcpClient()
  try {
   $client.ReceiveTimeout = 5000
   $client.SendTimeout = 15000
   $stream = $client.GetStream()
   $reader = [System.IO.StreamReader]::new($stream, [System.Text.Encoding]::ASCII, $false, 4096, $true)
   $first = $reader.ReadLine()
   if ([string]::IsNullOrWhiteSpace($first)) { continue }
   $parts = $first.Split(' ')
   for ($i=0; $i -lt 100; $i++) {
    $line = $reader.ReadLine()
    if ([string]::IsNullOrEmpty($line)) { break }
   }
   $status = '200 OK'
   $payload = [byte[]]@()
   $contentType = 'text/plain; charset=utf-8'
   $isHead = ($parts[0] -eq 'HEAD')
   if ($parts.Length -lt 2 -or ($parts[0] -ne 'GET' -and -not $isHead)) {
    $status = '405 Method Not Allowed'
   } else {
    try {
     $urlPath = [System.Uri]::UnescapeDataString(($parts[1].Split('?'))[0])
     $relative = $urlPath.TrimStart('/').Replace('/', [System.IO.Path]::DirectorySeparatorChar)
     if ([string]::IsNullOrEmpty($relative)) { $relative = 'index.html' }
     $candidate = [System.IO.Path]::GetFullPath((Join-Path $root $relative))
     if (-not $candidate.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
      $status = '403 Forbidden'
     } elseif (-not [System.IO.File]::Exists($candidate)) {
      $status = '404 Not Found'
     } else {
      $extension = [System.IO.Path]::GetExtension($candidate).ToLowerInvariant()
      if ($mime.ContainsKey($extension)) { $contentType = $mime[$extension] }
      else { $contentType = 'application/octet-stream' }
      $payload = [System.IO.File]::ReadAllBytes($candidate)
     }
    } catch { $status = '400 Bad Request' }
   }
   if ($status -ne '200 OK') {
    $contentType = 'text/plain; charset=utf-8'
    $payload = [System.Text.Encoding]::UTF8.GetBytes($status)
   }
   $headers = [string]::Join([Environment]::NewLine, @(
      "HTTP/1.1 $status", "Content-Type: $contentType",
      "Content-Length: $($payload.Length)", "Cache-Control: no-store",
      "X-Content-Type-Options: nosniff", "Connection: close", "", ""
   ))
   $headBytes = [System.Text.Encoding]::ASCII.GetBytes($headers)
   $stream.Write($headBytes,0,$headBytes.Length)
   if (-not $isHead -and $payload.Length -gt 0) { $stream.Write($payload,0,$payload.Length) }
   $stream.Flush()
  } catch {
   Write-Host "A local request failed: $($_.Exception.Message)"
  } finally { $client.Close() }
 }
} finally { $server.Stop() }
