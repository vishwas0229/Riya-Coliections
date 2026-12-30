<?php
if (PHP_SAPI !== 'cli' || getenv('APP_ENV') !== 'testing' || getenv('DB_NAME') !== 'riya_ci') {
    exit(1);
}
require_once __DIR__ . '/../app/config/environment.php';
require_once __DIR__ . '/../app/services/PaymentService.php';

function checkPayment($test) {
    if (!$test) throw new LogicException('Unexpected payment result');
}
function rejectedPayment(callable $fn, int $status) {
    try {
        $fn();
    } catch (RuntimeException $e) {
        if ($e->getCode() === $status) return;
        throw $e;
    }
    throw new LogicException('Invalid payment accepted');
}

// Run the actual local currency and callback checks with ephemeral test credentials.
$secret = bin2hex(random_bytes(32));
$webhookSecret = bin2hex(random_bytes(32));
putenv('RAZORPAY_KEY_ID=rzp_test_fixture');
putenv('RAZORPAY_KEY_SECRET=' . $secret);
putenv('RAZORPAY_WEBHOOK_SECRET=' . $webhookSecret);
$adapter = getRazorpayService();
checkPayment($adapter->generatePaymentOptions(['amount'=>209.99, 'razorpay_order_id'=>'order_demo'])['amount'] === 20999);
$signature = hash_hmac('sha256', 'order_demo|pay_demo', $secret);
checkPayment($adapter->verifyPaymentSignature('order_demo','pay_demo',$signature));
checkPayment(!$adapter->verifyPaymentSignature('order_other','pay_demo',$signature));
$payload = json_encode(['event'=>'payment.captured']);
checkPayment($adapter->processWebhook($payload, hash_hmac('sha256', $payload, $webhookSecret))['event'] === 'payment.captured');
checkPayment(!$adapter->verifyWebhookSignature($payload, 'invalid'));

// No real keys or outbound network. Gateway API returns rupees, webhook delivers paise.
$gateway = new class {
    public $calls = 0;
    public $capture = ['id'=>'pay_demo', 'order_id'=>'order_demo', 'amount'=>209.99,
        'currency'=>'INR', 'captured'=>true, 'status'=>'captured'];
    public function createOrder($input) {
        checkPayment((float)$input['amount'] === 209.99 && $input['currency'] === 'INR');
        $this->calls++;
        return ['id'=>'order_demo', 'amount'=>20999, 'currency'=>'INR'];
    }
    public function generatePaymentOptions($input) { return []; }
    public function validatePaymentData($input) { return true; }
    public function verifyPaymentSignature($order, $payment, $signature) { return $signature === 'fixture'; }
    public function getPaymentDetails($id) { return $this->capture; }
    public function processWebhook($payload, $signature) {
        return ['event'=>$payload, 'payload'=>['payment'=>['entity'=>['amount'=>20999] + $this->capture]]];
    }
};
$db = Database::getInstance();
$service = new PaymentService($gateway);
rejectedPayment(fn() => $service->confirmCODPayment(1), 409); // Already collected
$db->executeQuery("INSERT INTO orders(order_number,user_id,subtotal,total_amount,payment_method)
    VALUES ('TEST-PAY',1,209.99,209.99,'razorpay')");
$id = (int)$db->getConnection()->lastInsertId();
$input = ['order_id'=>$id,'customer_id'=>1,'payment_method'=>'razorpay','amount'=>1,'currency'=>'USD'];
rejectedPayment(fn() => $service->createPayment(['customer_id'=>999] + $input), 404);
$created = $service->createPayment($input);
$retry = $service->createPayment($input);
checkPayment($created['razorpay_order_id'] === $retry['razorpay_order_id'] && $gateway->calls === 1);
$callback = ['order_id'=>$id,'customer_id'=>1,'razorpay_order_id'=>'order_demo',
             'razorpay_payment_id'=>'pay_demo','razorpay_signature'=>'fixture'];
foreach (['customer_id'=>999, 'razorpay_signature'=>'wrong', 'razorpay_order_id'=>'order_other'] as $key=>$value) {
    rejectedPayment(fn() => $service->verifyRazorpayPayment([$key=>$value]+$callback), 400);
}
$valid = $gateway->capture;
foreach (['amount'=>1, 'currency'=>'USD', 'order_id'=>'other', 'captured'=>false, 'status'=>'authorized'] as $key=>$value) {
    $gateway->capture = [$key=>$value] + $valid;
    rejectedPayment(fn() => $service->verifyRazorpayPayment($callback), 409);
}
checkPayment($service->getPaymentByOrderId($id)['status'] === 'pending');
$gateway->capture = $valid;
checkPayment($service->verifyRazorpayPayment($callback)['order']['payment_status'] === 'paid');
$service->verifyRazorpayPayment($callback);
$service->processWebhook('payment.captured', 'fixture');
$service->processWebhook('payment.failed', 'fixture');
checkPayment($service->getPaymentByOrderId($id)['status'] === 'completed');
checkPayment((int)$db->fetchColumn('SELECT COUNT(*) FROM order_status_history WHERE order_id=?', [$id]) === 1);
echo "Payment ownership, amount, currency, capture and replay checks passed.\n";
