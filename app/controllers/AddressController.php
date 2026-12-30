<?php
require_once __DIR__ . '/../models/Address.php';

class AddressController {
    private Address $model;
    private int $userId;

    public function __construct() {
        $this->model = new Address();
        $this->userId = AuthMiddleware::authenticate()['id'];
    }

    private function fields(): array {
        $body = json_decode(file_get_contents('php://input'), true);
        if (!is_array($body)) {
            throw new InvalidArgumentException('Address required', 400);
        }
        $fields = [];
        foreach ($body as $key => $value) {
            $field = strtolower(preg_replace('/[A-Z]/', '_$0', $key));
            if (in_array($field, ['first_name', 'last_name', 'type', 'address_line1', 'address_line2',
                'phone', 'city', 'state', 'country', 'postal_code', 'is_default', 'is_saved'], true)) {
                $fields[$field] = $value;
            }
        }
        return $fields;
    }

    public function getUserAddresses() {
        Response::success('Addresses', ['addresses' => $this->model->getAddressesByUser($this->userId)]);
    }

    public function create() {
        $address = $this->model->createAddress($this->fields() +
            ['user_id' => $this->userId, 'type' => 'home', 'country' => 'India']);
        Response::success('Address saved', ['address' => $address], 201);
    }

    public function update($id) {
        $address = $this->model->getAddressById($id);
        if (!$address || !$address['is_saved'] || $address['user_id'] !== $this->userId) {
            return Response::notFound('Address not found');
        }
        $updated = $this->model->updateAddress($id, $this->fields() + $address);
        Response::success('Address updated', ['address' => $updated]);
    }

    public function delete($id) {
        $this->model->deleteAddress($id, $this->userId);
        Response::success('Address deleted');
    }
}
