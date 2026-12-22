# Serves this folder at http://localhost:3000 using only what ships with Windows. Reachable from this computer only.
param([int]$Port = 3000)
$root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\') + '\'
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.svg' = 'image/svg+xml'; '.json' = 'application/json' }
$server = New-Object Net.HttpListener
$server.Prefixes.Add("http://localhost:$Port/")
$server.Start()
Write-Host "Stat Trax is running at http://localhost:$Port/  (press Ctrl+C to stop)"
try {
  while ($server.IsListening) {
    $ctx = $server.GetContext()
    try {
      $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/').Replace('/', '\')
      if ($rel -eq '' -or $rel.EndsWith('\')) { $rel += 'index.html' }
      $file = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $rel))
      $type = $types[[IO.Path]::GetExtension($file).ToLower()]
      if ($file.StartsWith($root, 'OrdinalIgnoreCase') -and $type -and [IO.File]::Exists($file)) {
        $bytes = [IO.File]::ReadAllBytes($file)
        $ctx.Response.ContentType = $type
        $ctx.Response.Headers.Add('Cache-Control', 'no-store')
        $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
      } else { $ctx.Response.StatusCode = 404 }
    } catch { $ctx.Response.StatusCode = 500 } finally { try { $ctx.Response.Close() } catch {} }
  }
} finally { $server.Stop() }
