CREATE TABLE IF NOT EXISTS categories (
    id int(11) NOT NULL AUTO_INCREMENT,
    name varchar(100) NOT NULL,
    slug varchar(100) DEFAULT NULL,
    description text,
    parent_id int(11) DEFAULT NULL,
    image_url varchar(255) DEFAULT NULL,
    is_active tinyint(1) DEFAULT 1,
    sort_order int(11) DEFAULT 0,
    meta_title varchar(255) DEFAULT NULL,
    meta_description text,
    created_at timestamp DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY slug (slug),
    KEY parent_id (parent_id),
    KEY idx_active (is_active),
    KEY idx_sort (sort_order),
    CONSTRAINT categories_ibfk_1 FOREIGN KEY (parent_id) REFERENCES categories (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Products table
CREATE TABLE IF NOT EXISTS products (
    id int(11) NOT NULL AUTO_INCREMENT,
    name varchar(255) NOT NULL,
    slug varchar(255) DEFAULT NULL,
    description text,
    short_description varchar(500) DEFAULT NULL,
    sku varchar(100) DEFAULT NULL,
    price decimal(10,2) NOT NULL,
    sale_price decimal(10,2) DEFAULT NULL,
    cost_price decimal(10,2) DEFAULT NULL,
    stock_quantity int(11) DEFAULT 0,
    manage_stock tinyint(1) DEFAULT 1,
    stock_status enum('in_stock','out_of_stock','on_backorder') DEFAULT 'in_stock',
    weight decimal(8,2) DEFAULT NULL,
    dimensions varchar(100) DEFAULT NULL,
    category_id int(11) DEFAULT NULL,
    brand varchar(100) DEFAULT NULL,
    tags text,
    is_active tinyint(1) DEFAULT 1,
    is_featured tinyint(1) DEFAULT 0,
    visibility enum('visible','hidden','catalog','search') DEFAULT 'visible',
    meta_title varchar(255) DEFAULT NULL,
    meta_description text,
    created_at timestamp DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY slug (slug),
    UNIQUE KEY sku (sku),
    KEY category_id (category_id),
    KEY idx_active (is_active),
    KEY idx_featured (is_featured),
    KEY idx_stock_status (stock_status),
    KEY idx_price (price),
    CONSTRAINT products_ibfk_1 FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Product images table
CREATE TABLE IF NOT EXISTS product_images (
    id int(11) NOT NULL AUTO_INCREMENT,
    product_id int(11) NOT NULL,
    image_url varchar(255) NOT NULL,
    alt_text varchar(255) DEFAULT NULL,
    is_primary tinyint(1) DEFAULT 0,
    sort_order int(11) DEFAULT 0,
    created_at timestamp DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY product_id (product_id),
    KEY idx_primary (is_primary),
    KEY idx_sort (sort_order),
    CONSTRAINT product_images_ibfk_1 FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Addresses table
CREATE TABLE IF NOT EXISTS addresses (
    id int(11) NOT NULL AUTO_INCREMENT,
    user_id int(11) NOT NULL,
    type enum('home','work','other') DEFAULT 'home',
    first_name varchar(100) NOT NULL,
    last_name varchar(100) NOT NULL,
    company varchar(100) DEFAULT NULL,
    address_line1 varchar(255) NOT NULL,
    address_line2 varchar(255) DEFAULT NULL,
    city varchar(100) NOT NULL,
    state varchar(100) NOT NULL,
    postal_code varchar(20) NOT NULL,
    country varchar(100) NOT NULL DEFAULT 'India',
    phone varchar(20) DEFAULT NULL,
    is_default tinyint(1) DEFAULT 0,
    created_at timestamp DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY user_id (user_id),
    KEY idx_type (type),
    KEY idx_default (is_default),
    CONSTRAINT addresses_ibfk_1 FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Orders table
CREATE TABLE IF NOT EXISTS orders (
    id int(11) NOT NULL AUTO_INCREMENT,
    order_number varchar(50) NOT NULL,
    user_id int(11) DEFAULT NULL,
    status enum('pending','confirmed','processing','shipped','delivered','cancelled','refunded') DEFAULT 'pending',
    payment_status enum('pending','completed','paid','failed','refunded','partially_refunded') DEFAULT 'pending',
    payment_method varchar(50) DEFAULT NULL,
    payment_id varchar(255) DEFAULT NULL,
    subtotal decimal(10,2) NOT NULL DEFAULT 0.00,
    tax_amount decimal(10,2) DEFAULT 0.00,
    shipping_amount decimal(10,2) DEFAULT 0.00,
    discount_amount decimal(10,2) DEFAULT 0.00,
    total_amount decimal(10,2) NOT NULL,
    currency varchar(3) DEFAULT 'INR',
    billing_address_id INT,
    shipping_address_id INT,
    checkout_key VARCHAR(80),
    expected_delivery_date DATE,
    UNIQUE KEY order_attempt (user_id, checkout_key),
    FOREIGN KEY (shipping_address_id) REFERENCES addresses(id),
    FOREIGN KEY (billing_address_id) REFERENCES addresses(id),
    notes text,
    shipped_at datetime DEFAULT NULL,
    delivered_at datetime DEFAULT NULL,
    created_at timestamp DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY order_number (order_number),
    KEY user_id (user_id),
    KEY idx_status (status),
    KEY idx_payment_status (payment_status),
    KEY idx_created (created_at),
    CONSTRAINT orders_user_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Order items table
CREATE TABLE IF NOT EXISTS order_items (
    id int(11) NOT NULL AUTO_INCREMENT,
    order_id int(11) NOT NULL,
    product_id int(11) NOT NULL,
    product_name varchar(255) NOT NULL,
    product_sku varchar(100) DEFAULT NULL,
    quantity int(11) NOT NULL,
    unit_price decimal(10,2) NOT NULL,
    total_price decimal(10,2) NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    created_at timestamp DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY order_id (order_id),
    KEY product_id (product_id),
    CONSTRAINT order_items_ibfk_1 FOREIGN KEY (order_id) REFERENCES orders (id) ON DELETE CASCADE,
    CONSTRAINT order_items_ibfk_2 FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;


CREATE TABLE IF NOT EXISTS order_status_history (
    id INT PRIMARY KEY AUTO_INCREMENT,
    order_id INT NOT NULL,
    status VARCHAR(32) NOT NULL,
    notes TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS cart_items (
    user_id INT NOT NULL,
    product_id INT NOT NULL,
    quantity INT NOT NULL,
    PRIMARY KEY (user_id, product_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
