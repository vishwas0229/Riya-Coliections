<?php
// Example prices and stock only. Run on a new development or disposable testing DB.
if (PHP_SAPI !== 'cli') exit(1);
require_once __DIR__ . '/../app/config/environment.php';
require_once __DIR__ . '/../app/config/database.php';
if (!in_array(env('APP_ENV'), ['development','testing'], true)) {
    throw new RuntimeException('Demo products require a development or test environment');
}
$db = Database::getInstance()->getConnection();
$files = glob(__DIR__ . '/../public/assets/Products/*.png');
if (!$files || $db->query('SELECT (SELECT COUNT(*) FROM categories)+(SELECT COUNT(*) FROM products)')->fetchColumn()) {
    throw new RuntimeException('Use an empty catalog and the bundled product images');
}
$db->beginTransaction();
try {
    $categories = [];
    $add = $db->prepare('INSERT INTO categories (name,image_url) VALUES (?,?)');
    foreach (['Face Makeup','Lip Care','Hair Care','Skin Care'] as $category) {
        $add->execute([$category, '/assets/categories/' . str_replace(' ', '_', $category) . '.png']);
        $categories[] = $db->lastInsertId();
    }
    $product = $db->prepare('INSERT INTO products (name,description,price,stock_quantity,category_id,is_featured) VALUES (?,?,?,?,?,?)');
    $image = $db->prepare('INSERT INTO product_images(product_id, image_url, alt_text, is_primary) VALUES (?,?,?,1)');
    foreach ($files as $i=>$file) {
        $name = str_replace('_',' ',basename($file,'.png'));
        $category = preg_match('/lip/i',$name) ? 1 : (preg_match('/hair|shampoo/i',$name) ? 2 :
            (preg_match('/foundation|highlighter/i',$name) ? 0 : 3));
        $product->execute([$name,'Demo listing for checkout testing.',199 + 50 * ($i % 8),10,$categories[$category],(int)($i % 4 === 0)]);
        $image->execute([$db->lastInsertId(), '/assets/Products/' . basename($file), $name]);
    }
    $db->commit();
    echo count($files) . " demo products inserted\n";
} catch (Throwable $e) {
    $db->rollBack();
    throw $e;
}
