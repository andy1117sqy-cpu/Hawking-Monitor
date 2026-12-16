# Tiles every PNG in a folder into one contact sheet: .\scripts\contact-sheet.ps1 <folder> <out.png> [columns] [tileWidth]
param([string]$Folder, [string]$Out, [int]$Columns = 4, [int]$TileWidth = 700)
Add-Type -AssemblyName System.Drawing
$files = Get-ChildItem $Folder -Filter *.png | Sort-Object Name
$first = [System.Drawing.Image]::FromFile($files[0].FullName)
$tileHeight = [int]($TileWidth * $first.Height / $first.Width)
$first.Dispose()
$rows = [Math]::Ceiling($files.Count / $Columns)
$sheet = New-Object System.Drawing.Bitmap ($Columns * $TileWidth), ($rows * ($tileHeight + 28))
$g = [System.Drawing.Graphics]::FromImage($sheet)
$g.Clear([System.Drawing.Color]::FromArgb(12, 24, 30))
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$font = New-Object System.Drawing.Font 'Segoe UI', 13
for ($i = 0; $i -lt $files.Count; $i++) {
  $img = [System.Drawing.Image]::FromFile($files[$i].FullName)
  $x = ($i % $Columns) * $TileWidth; $y = [Math]::Floor($i / $Columns) * ($tileHeight + 28)
  $g.DrawImage($img, $x, $y + 28, $TileWidth, $tileHeight)
  $g.DrawString($files[$i].BaseName, $font, [System.Drawing.Brushes]::White, $x + 6, $y + 3)
  $img.Dispose()
}
$sheet.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $sheet.Dispose()
