CREATE DATABASE IF NOT EXISTS db_menu
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE DATABASE IF NOT EXISTS db_order
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE DATABASE IF NOT EXISTS db_admin
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE db_menu;

CREATE TABLE IF NOT EXISTS menus (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  category VARCHAR(50) NOT NULL,
  price INT NOT NULL,
  description VARCHAR(255) NULL,
  image_url VARCHAR(255) NULL,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_menus_active (deleted_at, category)
) ENGINE=InnoDB;

USE db_admin;

CREATE TABLE IF NOT EXISTS admins (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

USE db_order;

CREATE TABLE IF NOT EXISTS orders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_code VARCHAR(40) UNIQUE NOT NULL,
  table_number VARCHAR(10) NOT NULL,
  total_amount INT NOT NULL,
  payment_status ENUM('UNPAID', 'PAID', 'FAILED') NOT NULL DEFAULT 'UNPAID',
  payment_method ENUM('ONLINE', 'CASH') NOT NULL,
  payment_type VARCHAR(50) NULL,
  paid_at TIMESTAMP NULL DEFAULT NULL,
  snap_token VARCHAR(255) NULL,
  order_status ENUM('PENDING', 'PREPARING', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_orders_table_cash (table_number, payment_method, payment_status, order_status),
  INDEX idx_orders_expiry (payment_status, order_status, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS order_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  order_id INT NOT NULL,
  menu_id INT NOT NULL,
  menu_name_snapshot VARCHAR(100) NOT NULL,
  price_at_order INT NOT NULL,
  quantity INT NOT NULL,
  custom_note VARCHAR(255) NULL,
  CONSTRAINT fk_order_items_order
    FOREIGN KEY (order_id) REFERENCES orders(id)
    ON DELETE CASCADE
) ENGINE=InnoDB;
