<?php
// Build catalog previews only. Product detail keeps the original image.
if (PHP_SAPI !== 'cli') exit(1);
if (!function_exists('imagewebp') || !function_exists('imagecreatefrompng')) {
    throw new RuntimeException('Install PHP GD with WebP and PNG support.');
}
$root = __DIR__ . '/../public/assets';
$dest = $root . '/thumbnails';
if (!is_dir($dest) && !mkdir($dest, 0755, true)) throw new RuntimeException('Cannot create thumbnail directory');
$sources = glob($root . '/Products/*.png');
if (!$sources) throw new RuntimeException('No product PNGs found');
$original = $compressed = 0;
foreach ($sources as $source) {
    $out = $dest . '/' . basename($source, '.png') . '.webp';
    $original += filesize($source);
    if (!is_file($out) || filemtime($source) > filemtime($out)) {
        $image = imagecreatefrompng($source);
        $scale = min(1, 480 / max(imagesx($image), imagesy($image)));
        $w = max(1, (int)round(imagesx($image) * $scale));
        $h = max(1, (int)round(imagesy($image) * $scale));
        $preview = imagecreatetruecolor($w, $h);
        imagealphablending($preview, false);
        imagesavealpha($preview, true);
        imagecopyresampled($preview, $image, 0, 0, 0, 0, $w, $h, imagesx($image), imagesy($image));
        $tmp = tempnam($dest, 'webp');
        if (!imagewebp($preview, $tmp, 82) || !filesize($tmp) || !chmod($tmp, 0644) || !rename($tmp, $out)) {
            throw new RuntimeException('Thumbnail build failed for ' . basename($source));
        }
        unset($image, $preview);
    }
    $compressed += filesize($out);
}
printf("%d catalog images, %d bytes original, %d bytes WebP\n", count($sources), $original, $compressed);
