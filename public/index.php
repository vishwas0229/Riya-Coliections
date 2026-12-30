<?php
// Development router for php -S. Production servers serve existing assets directly.
$path = rawurldecode(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/');
if (str_starts_with($path, '/api/')) {
    require __DIR__ . '/config.php';
    return;
}
if ($path === '/') {
    readfile(__DIR__ . '/index.html');
    return;
}
$pages = ['products','product','cart','checkout','profile','help','wishlist','login','register','admin'];
$slug = trim($path, '/');
if (in_array($slug, ['orders','pages/orders.html'], true)) {
    header('Location: /pages/profile.html#orders');
    return;
}
if (in_array($slug, $pages, true)) {
    $page = $slug === 'admin' ? 'admin-login' : $slug;
    $query = $_SERVER['QUERY_STRING'] ?? '';
    header('Location: /pages/' . $page . '.html' . ($query ? '?' . $query : ''));
    return;
}
if (preg_match('~^/product/(\d+)$~', $path, $match)) {
    header('Location: /pages/product.html?id=' . $match[1]);
    return;
}
if (PHP_SAPI === 'cli-server' && !str_contains($path, '..') &&
    preg_match('~\.(html|css|js|svg|png|webp|jpe?g|gif|ico|woff2?)$~i', $path) && is_file(__DIR__ . $path)) {
    return false;
}
http_response_code(404);
echo 'Page not found';
