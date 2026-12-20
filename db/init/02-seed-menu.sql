USE db_menu;

INSERT INTO menus (name, category, price, description, image_url, is_available) VALUES
  ('Es Kopi Susu Gula Aren', 'Kopi', 22000, 'Espresso, susu segar dingin, dan gula aren asli.', '/images/menu/kopi-susu.webp', TRUE),
  ('Hot Americano', 'Kopi', 18000, 'Double shot espresso dengan air panas.', '/images/menu/americano.webp', TRUE),
  ('Hot Cafe Latte', 'Kopi', 24000, 'Espresso dengan steamed milk lembut.', '/images/menu/cafe-latte.webp', TRUE),
  ('Roti Bakar Cokelat Keju', 'Roti & Pastry', 20000, 'Roti panggang tebal isi cokelat leleh dan keju parut.', '/images/menu/roti-bakar.webp', TRUE),
  ('Butter Croissant', 'Roti & Pastry', 19000, 'Croissant panggang renyah beraroma mentega.', '/images/menu/croissant.webp', TRUE),
  ('Kentang Goreng', 'Camilan', 17000, 'Kentang goreng renyah disajikan hangat dengan sedikit garam.', '/images/menu/kentang-goreng.webp', TRUE);
