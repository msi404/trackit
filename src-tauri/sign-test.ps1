param(
    [Parameter(Mandatory)]
    # NSIS signs its generated uninstaller before embedding it in the setup EXE.
    [ValidatePattern('(?i)(\.(exe|dll)|[\\/]nst[0-9a-f]+\.tmp)$')]
    [string] $Path
)

$ErrorActionPreference = 'Stop'
$file = (Get-Item -LiteralPath $Path).FullName
# Preserve vendor signatures, including Microsoft's WebView2 loader. Tauri also
# passes its staged, unsigned NSIS plugins to the signing hook.
$existing = Get-AuthenticodeSignature -LiteralPath $file
if ($existing.Status -eq 'Valid') {
    return
}
if ([System.IO.Path]::GetFileName($file) -eq 'WebView2Loader.dll') {
    throw "WebView2 loader signature could not be verified"
}
$subject = 'CN=Trackit Local Test'
$name = 'Trackit local test signing'
$cert = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert |
    Where-Object {
        $_.Subject -eq $subject -and $_.Issuer -eq $subject -and
        $_.FriendlyName -eq $name -and $_.HasPrivateKey -and
        $_.NotBefore -le (Get-Date) -and $_.NotAfter -gt (Get-Date).AddDays(1)
    } | Sort-Object NotAfter -Descending | Select-Object -First 1

if (-not $cert) {
    $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $subject `
        -FriendlyName $name -CertStoreLocation Cert:\CurrentUser\My `
        -KeyExportPolicy NonExportable -HashAlgorithm SHA256 -KeyLength 3072 `
        -NotAfter (Get-Date).AddYears(1)
}

Set-AuthenticodeSignature -LiteralPath $file -Certificate $cert `
    -HashAlgorithm SHA256 -IncludeChain Signer | Out-Null
$result = Get-AuthenticodeSignature -LiteralPath $file
# The local test certificate is deliberately absent from trusted roots.
if ($result.SignerCertificate.Thumbprint -ne $cert.Thumbprint -or
    $result.Status -notin 'Valid', 'UnknownError', 'NotTrusted') {
    throw "Test signing failed for $file ($($result.Status))"
}
Write-Output "Test-signed $file with $($cert.Thumbprint)"
