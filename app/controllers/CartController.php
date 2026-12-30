<?php
class CartController {
    private Database $db;
    private int $userId;

    public function __construct() {
        $this->db = Database::getInstance();
        $this->userId = AuthMiddleware::authenticate()['id'];
    }

    public function show() {
        $items = $this->db->fetchAll(
            'SELECT c.product_id, c.quantity, p.name, p.brand, p.sku, p.price,
                    IF(p.is_active, p.stock_quantity, 0) AS stock_quantity,
                    (SELECT image_url FROM product_images WHERE product_id = p.id
                     ORDER BY is_primary DESC, sort_order, id LIMIT 1) AS image_url
             FROM cart_items c JOIN products p ON c.product_id = p.id
             WHERE c.user_id = ? ORDER BY c.product_id', [$this->userId]
        );
        $count = array_sum(array_column($items, 'quantity'));
        Response::success('Shopping cart', ['items' => $items, 'count' => $count, 'itemCount' => $count]);
    }

    public function add() {
        $this->save(true);
    }

    public function update() {
        $this->save(false);
    }

    private function save(bool $increment) {
        $data = json_decode(file_get_contents('php://input'), true);
        $id = filter_var($data['product_id'] ?? $data['productId'] ?? null, FILTER_VALIDATE_INT);
        $qty = filter_var($data['quantity'] ?? null, FILTER_VALIDATE_INT);
        if ($id < 1 || $qty < 1 || $qty > 99) {
            return Response::error('Invalid product or quantity', 422);
        }
        $this->db->beginTransaction();
        try {
            $stock = $this->db->fetchColumn('SELECT stock_quantity FROM products WHERE id=? AND is_active=1 FOR UPDATE', [$id]);
            $old = $this->db->fetchColumn('SELECT quantity FROM cart_items WHERE user_id=? AND product_id=? FOR UPDATE', [$this->userId, $id]);
            if (!$increment && !$old) {
                throw new RuntimeException('Cart item not found', 404);
            }
            $qty += $increment ? (int)$old : 0;
            if ($qty > min(99, (int)$stock)) {
                throw new RuntimeException('Quantity exceeds available stock', 409);
            }
            $this->db->executeQuery(
                'INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE quantity=?', [$this->userId, $id, $qty, $qty]
            );
            $this->db->commit();
        } catch (Throwable $e) {
            $this->db->rollback();
            throw $e;
        }
        $this->show();
    }

    public function remove($id) {
        $this->db->executeQuery('DELETE FROM cart_items WHERE user_id=? AND product_id=?', [$this->userId, $id]);
        $this->show();
    }

    public function clear() {
        $this->db->executeQuery('DELETE FROM cart_items WHERE user_id=?', [$this->userId]);
        $this->show();
    }
}
