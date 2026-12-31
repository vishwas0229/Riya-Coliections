ALTER TABLE orders ADD COLUMN tracking_number VARCHAR(80) NULL;
ALTER TABLE store_outbox ADD COLUMN channel ENUM('email','sms') NOT NULL DEFAULT 'email',
  ADD COLUMN provider_id VARCHAR(64) NULL;
CREATE TABLE IF NOT EXISTS order_sms (
  order_id INT PRIMARY KEY,
  phone VARCHAR(16) NOT NULL,
  provider ENUM('mock','twilio') NOT NULL,
  INDEX subscription_limit(phone,opted_in_at),
  opted_in_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB;
