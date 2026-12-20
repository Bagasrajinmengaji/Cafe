import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BackIcon, CartIcon, CloseIcon, SearchIcon } from '../components/Icons.jsx';
import {
  TABLE_LIST,
  apiFetch,
  ensureMidtransSnapLoaded,
  formatRupiah,
  normalizeTableParam,
} from '../lib/api.js';

const CART_STORAGE_KEY = 'cafenan23_cart_v1';
const METHOD_STORAGE_KEY = 'cafenan23_method_v1';
const TABLE_STORAGE_KEY = 'cafenan23_table_v1';

function loadSavedCart() {
  try {
    const raw = sessionStorage.getItem(CART_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function CustomerOrderPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const qrTable = useMemo(() => normalizeTableParam(searchParams.get('table')), [searchParams]);
  const [selectedTable, setSelectedTable] = useState(() => {
    if (qrTable) return qrTable;
    return normalizeTableParam(sessionStorage.getItem(TABLE_STORAGE_KEY)) || '01';
  });

  const [paymentMethod, setPaymentMethod] = useState(() => {
    const saved = sessionStorage.getItem(METHOD_STORAGE_KEY);
    return saved === 'ONLINE' || saved === 'CASH' ? saved : 'CASH';
  });

  const [hasChosenMethod, setHasChosenMethod] = useState(() =>
    Boolean(sessionStorage.getItem(METHOD_STORAGE_KEY))
  );

  const [menus, setMenus] = useState([]);
  const [loadingMenus, setLoadingMenus] = useState(true);
  const [menuError, setMenuError] = useState('');

  const [activeCategory, setActiveCategory] = useState('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  const [cart, setCart] = useState(loadSavedCart);
  const [detailMenu, setDetailMenu] = useState(null);
  const [detailQty, setDetailQty] = useState(1);
  const [detailNote, setDetailNote] = useState('');

  const [isCartOpen, setIsCartOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');

  useEffect(() => {
    if (qrTable) {
      setSelectedTable(qrTable);
      sessionStorage.setItem(TABLE_STORAGE_KEY, qrTable);
    }
  }, [qrTable]);

  useEffect(() => {
    sessionStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
  }, [cart]);

  async function fetchCatalog() {
    setLoadingMenus(true);
    setMenuError('');
    try {
      const data = await apiFetch('/api/menus');
      setMenus(Array.isArray(data.menus) ? data.menus : []);
    } catch (err) {
      setMenuError(err.message || 'Gagal memuat daftar menu.');
    } finally {
      setLoadingMenus(false);
    }
  }

  useEffect(() => {
    fetchCatalog();
  }, []);

  useEffect(() => {
    if (paymentMethod === 'ONLINE') {
      ensureMidtransSnapLoaded();
    }
  }, [paymentMethod]);

  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape') {
        if (detailMenu) setDetailMenu(null);
        else if (isCartOpen && !submitting) setIsCartOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [detailMenu, isCartOpen, submitting]);

  const categories = useMemo(() => {
    const unique = [...new Set(menus.map((m) => m.category))];
    return ['Semua', ...unique];
  }, [menus]);

  useEffect(() => {
    if (activeCategory !== 'Semua' && !categories.includes(activeCategory)) {
      setActiveCategory('Semua');
    }
  }, [categories, activeCategory]);

  const filteredMenus = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menus.filter((m) => {
      const catMatch = activeCategory === 'Semua' || m.category === activeCategory;
      const queryMatch =
        !q ||
        m.name.toLowerCase().includes(q) ||
        (m.description && m.description.toLowerCase().includes(q));
      return catMatch && queryMatch;
    });
  }, [menus, activeCategory, searchQuery]);

  const groupedMenus = useMemo(() => {
    const map = new Map();
    for (const item of filteredMenus) {
      const list = map.get(item.category) || [];
      list.push(item);
      map.set(item.category, list);
    }
    return [...map.entries()];
  }, [filteredMenus]);

  const qtyByMenuId = useMemo(() => {
    const map = new Map();
    for (const item of cart) {
      map.set(item.menu_id, (map.get(item.menu_id) || 0) + item.quantity);
    }
    return map;
  }, [cart]);

  const totalItems = useMemo(() => cart.reduce((acc, it) => acc + it.quantity, 0), [cart]);
  const totalPrice = useMemo(
    () => cart.reduce((acc, it) => acc + it.price * it.quantity, 0),
    [cart]
  );

  function handleTableSelect(val) {
    setSelectedTable(val);
    sessionStorage.setItem(TABLE_STORAGE_KEY, val);
  }

  function handleConfirmMethod(e) {
    e.preventDefault();
    sessionStorage.setItem(METHOD_STORAGE_KEY, paymentMethod);
    sessionStorage.setItem(TABLE_STORAGE_KEY, selectedTable);
    setHasChosenMethod(true);
  }

  function openItemSheet(menu) {
    if (!menu.is_available) return;
    setDetailMenu(menu);
    setDetailQty(1);
    setDetailNote('');
  }

  function addDetailToCart(e) {
    e.preventDefault();
    if (!detailMenu) return;
    const trimmedNote = detailNote.trim().slice(0, 200);

    setCart((prev) => {
      const existingIdx = prev.findIndex(
        (it) => it.menu_id === detailMenu.id && (it.custom_note || '') === trimmedNote
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        const combined = Math.min(20, next[existingIdx].quantity + detailQty);
        next[existingIdx] = { ...next[existingIdx], quantity: combined };
        return next;
      }
      return [
        ...prev,
        {
          cart_key: `${detailMenu.id}-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
          menu_id: detailMenu.id,
          name: detailMenu.name,
          price: detailMenu.price,
          image_url: detailMenu.image_url,
          quantity: detailQty,
          custom_note: trimmedNote,
        },
      ];
    });
    setDetailMenu(null);
  }

  function updateCartQty(cartKey, delta) {
    setCart((prev) =>
      prev
        .map((it) =>
          it.cart_key === cartKey
            ? { ...it, quantity: Math.min(20, it.quantity + delta) }
            : it
        )
        .filter((it) => it.quantity > 0)
    );
  }

  function updateCartNote(cartKey, note) {
    setCart((prev) =>
      prev.map((it) =>
        it.cart_key === cartKey ? { ...it, custom_note: note.slice(0, 200) } : it
      )
    );
  }

  async function handleCheckout() {
    if (cart.length === 0 || submitting) return;
    setSubmitting(true);
    setCheckoutError('');

    try {
      const created = await apiFetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          table_number: selectedTable,
          payment_method: paymentMethod,
          items: cart.map((it) => ({
            menu_id: it.menu_id,
            quantity: it.quantity,
            custom_note: it.custom_note?.trim() || null,
          })),
        }),
      });

      setCart([]);
      sessionStorage.removeItem(CART_STORAGE_KEY);
      setIsCartOpen(false);

      if (paymentMethod === 'ONLINE' && created.snap_token) {
        const snap = await ensureMidtransSnapLoaded();
        if (snap) {
          snap.pay(created.snap_token, {
            onSuccess: async () => {
              await apiFetch(`/api/orders/${created.order_code}/sync-payment`, {
                method: 'POST',
              }).catch(() => {});
              navigate(`/order/${created.order_code}`);
            },
            onPending: async () => {
              await apiFetch(`/api/orders/${created.order_code}/sync-payment`, {
                method: 'POST',
              }).catch(() => {});
              navigate(`/order/${created.order_code}`);
            },
            onError: () => {
              navigate(`/order/${created.order_code}`);
            },
            onClose: () => {
              navigate(`/order/${created.order_code}`);
            },
          });
          return;
        }
      }

      navigate(`/order/${created.order_code}`);
    } catch (err) {
      setCheckoutError(err.message || 'Gagal membuat pesanan.');
      if (err.code === 'ITEM_UNAVAILABLE') {
        fetchCatalog();
      }
    } finally {
      setSubmitting(false);
    }
  }

  // Screen 1: Initial Payment Method & Table Confirmation
  if (!hasChosenMethod) {
    return (
      <div className="min-h-screen bg-[#FDEFD3] text-[#6F2F14] flex flex-col">
        <header className="max-w-lg w-full mx-auto px-4 pt-6 pb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/images/logo.webp"
              alt="Logo Cafenan 23"
              className="w-12 h-12 rounded-xl object-cover border border-[#EAD6B8]"
            />
            <div>
              <h1 className="text-2xl font-extrabold leading-tight">Cafenan 23</h1>
              <p className="text-sm text-[#7A4B35]">Pesan langsung dari meja Anda</p>
            </div>
          </div>
          <Link
            to="/admin"
            className="min-h-[44px] px-3 inline-flex items-center text-sm font-medium text-[#6F2F14] underline underline-offset-4"
          >
            Layar Staf
          </Link>
        </header>

        <main className="max-w-lg w-full mx-auto px-4 pb-10 flex-1 flex flex-col justify-center">
          <form
            onSubmit={handleConfirmMethod}
            className="bg-white rounded-3xl border border-[#EAD6B8] p-6 space-y-6"
          >
            <div>
              <h2 className="text-2xl font-bold leading-snug">
                Pilih nomor meja dan cara pembayaran
              </h2>
              <p className="text-sm text-[#7A4B35] mt-1">
                Anda masih bisa mengubah cara pembayaran sebelum mengirim pesanan.
              </p>
            </div>

            <div>
              {qrTable ? (
                <div className="rounded-xl bg-[#FDEFD3] border border-[#EAD6B8] px-4 py-3 flex items-center justify-between">
                  <span className="text-sm font-medium text-[#7A4B35]">Nomor Meja (QR)</span>
                  <span className="text-lg font-bold text-[#6F2F14]">Meja {qrTable}</span>
                </div>
              ) : (
                <div>
                  <label htmlFor="welcome-table" className="block text-sm font-semibold mb-1.5">
                    Pilih Nomor Meja
                  </label>
                  <select
                    id="welcome-table"
                    value={selectedTable}
                    onChange={(e) => handleTableSelect(e.target.value)}
                    className="w-full min-h-[48px] rounded-xl border border-[#D8BFA0] bg-white px-3.5 text-base font-medium text-[#6F2F14]"
                  >
                    {TABLE_LIST.map((t) => (
                      <option key={t} value={t}>
                        Meja {t}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold mb-1">Cara Pembayaran</legend>

              <label
                className={`flex items-start gap-3.5 p-4 rounded-2xl border-2 cursor-pointer transition-colors ${
                  paymentMethod === 'CASH'
                    ? 'border-[#6F2F14] bg-[#FDEFD3]/60'
                    : 'border-[#EAD6B8] bg-white'
                }`}
              >
                <input
                  type="radio"
                  name="payment_method"
                  value="CASH"
                  checked={paymentMethod === 'CASH'}
                  onChange={() => setPaymentMethod('CASH')}
                  className="mt-1 w-5 h-5 accent-[#6F2F14]"
                />
                <div>
                  <span className="block text-base font-semibold">Bayar Tunai di Kasir</span>
                  <span className="block text-sm text-[#7A4B35] mt-0.5">
                    Pesan dari ponsel, lalu sebutkan nomor meja saat membayar di kasir.
                  </span>
                </div>
              </label>

              <label
                className={`flex items-start gap-3.5 p-4 rounded-2xl border-2 cursor-pointer transition-colors ${
                  paymentMethod === 'ONLINE'
                    ? 'border-[#6F2F14] bg-[#FDEFD3]/60'
                    : 'border-[#EAD6B8] bg-white'
                }`}
              >
                <input
                  type="radio"
                  name="payment_method"
                  value="ONLINE"
                  checked={paymentMethod === 'ONLINE'}
                  onChange={() => setPaymentMethod('ONLINE')}
                  className="mt-1 w-5 h-5 accent-[#6F2F14]"
                />
                <div>
                  <span className="block text-base font-semibold">Bayar Online Sekarang</span>
                  <span className="block text-sm text-[#7A4B35] mt-0.5">
                    QRIS, GoPay, ShopeePay, atau Virtual Account Bank (Midtrans).
                  </span>
                </div>
              </label>
            </fieldset>

            <button
              type="submit"
              className="w-full min-h-[52px] rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] active:bg-[#E7AE18] text-[#6F2F14] font-bold text-base transition-colors cursor-pointer"
            >
              Mulai Pilih Menu
            </button>
          </form>
        </main>
      </div>
    );
  }

  // Screen 2: Main Ordering Menu
  return (
    <div className="min-h-screen bg-[#FDEFD3] text-[#6F2F14] pb-28">
      <header className="sticky top-0 z-20 bg-[#FDEFD3] border-b border-[#EAD6B8]">
        <div className="max-w-3xl mx-auto px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/images/logo.webp"
              alt="Logo Cafenan 23"
              className="w-10 h-10 rounded-xl object-cover border border-[#EAD6B8] shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-xl font-extrabold leading-none truncate">Cafenan 23</h1>
              <button
                type="button"
                onClick={() => {
                  sessionStorage.setItem(METHOD_STORAGE_KEY, paymentMethod);
                  setHasChosenMethod(false);
                }}
                className="min-h-[32px] text-xs font-medium text-[#7A4B35] underline underline-offset-2 text-left cursor-pointer"
              >
                {paymentMethod === 'CASH' ? 'Bayar Tunai di Kasir' : 'Bayar Online'} (Ubah)
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {qrTable ? (
              <span
                className="min-h-[44px] px-3.5 rounded-xl bg-white border border-[#EAD6B8] inline-flex items-center text-sm font-bold"
                title="Nomor meja terkunci dari QR"
              >
                Meja {qrTable}
              </span>
            ) : (
              <div>
                <label htmlFor="header-table" className="sr-only">
                  Nomor Meja
                </label>
                <select
                  id="header-table"
                  value={selectedTable}
                  onChange={(e) => handleTableSelect(e.target.value)}
                  className="min-h-[44px] rounded-xl bg-white border border-[#D8BFA0] px-3 text-sm font-bold text-[#6F2F14]"
                >
                  {TABLE_LIST.map((t) => (
                    <option key={t} value={t}>
                      Meja {t}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        <div className="max-w-3xl mx-auto px-3 sm:px-4 pb-3">
          <div className="relative">
            <label htmlFor="menu-search" className="sr-only">
              Cari menu
            </label>
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#7A4B35] pointer-events-none">
              <SearchIcon className="w-5 h-5" />
            </span>
            <input
              id="menu-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari kopi, roti, atau camilan..."
              className="w-full min-h-[44px] rounded-full bg-white border border-[#D8BFA0] pl-11 pr-10 text-sm text-[#6F2F14] placeholder:text-[#7A4B35]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Hapus pencarian"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full inline-flex items-center justify-center text-[#6F2F14] cursor-pointer"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-2.5 sm:px-4 pt-4">
        {loadingMenus ? (
          <div className="bg-white rounded-2xl border border-[#EAD6B8] p-6 text-center">
            <p className="font-semibold text-base">Memuat katalog menu Cafenan 23...</p>
            <p className="text-sm text-[#7A4B35] mt-1">Mohon tunggu sebentar.</p>
          </div>
        ) : menuError ? (
          <div className="bg-white rounded-2xl border border-[#EAD6B8] p-6 text-center space-y-3">
            <p className="font-semibold text-[#991B1B]">{menuError}</p>
            <p className="text-sm text-[#7A4B35]">
              Katalog menu belum bisa ditampilkan saat ini.
            </p>
            <button
              type="button"
              onClick={fetchCatalog}
              className="min-h-[44px] px-5 rounded-full bg-[#FFC93C] text-[#6F2F14] font-bold text-sm cursor-pointer"
            >
              Muat Ulang Menu
            </button>
          </div>
        ) : menus.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#EAD6B8] p-6 text-center">
            <p className="font-semibold text-base">Belum ada menu yang terdaftar.</p>
            <p className="text-sm text-[#7A4B35] mt-1">
              Silakan hubungi kasir atau buka Layar Staf untuk menambahkan menu.
            </p>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 sm:gap-4">
            {/* Sticky Category Sidebar */}
            <nav
              aria-label="Kategori Menu"
              className="w-24 sm:w-36 shrink-0 sticky top-[122px] space-y-1.5"
            >
              {categories.map((cat) => {
                const isActive = activeCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`w-full min-h-[48px] px-2.5 py-2 rounded-xl text-left text-xs sm:text-sm font-semibold transition-colors cursor-pointer break-words ${
                      isActive
                        ? 'bg-[#6F2F14] text-[#FDEFD3]'
                        : 'bg-white text-[#6F2F14] border border-[#EAD6B8] hover:bg-[#FFF8EB]'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </nav>

            {/* Right Menu Feed */}
            <div className="flex-1 min-w-0 space-y-6">
              {groupedMenus.length === 0 ? (
                <div className="bg-white rounded-2xl border border-[#EAD6B8] p-5 text-center space-y-3">
                  <p className="font-semibold text-base">
                    Tidak ada menu yang cocok dengan pencarian &ldquo;{searchQuery}&rdquo;.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setActiveCategory('Semua');
                    }}
                    className="min-h-[44px] px-5 rounded-full bg-[#FFC93C] text-[#6F2F14] font-bold text-sm cursor-pointer"
                  >
                    Tampilkan Semua Menu
                  </button>
                </div>
              ) : (
                groupedMenus.map(([categoryName, items]) => (
                  <section key={categoryName} className="space-y-3">
                    <div className="flex items-baseline justify-between px-1">
                      <h2 className="text-xl font-extrabold">{categoryName}</h2>
                      <span className="text-xs font-medium text-[#7A4B35]">
                        {items.length} menu
                      </span>
                    </div>

                    <div className="space-y-3">
                      {items.map((menu) => {
                        const inCartQty = qtyByMenuId.get(menu.id) || 0;
                        return (
                          <article
                            key={menu.id}
                            className={`bg-white rounded-2xl border border-[#EAD6B8] p-3.5 flex items-start justify-between gap-3 ${
                              !menu.is_available ? 'opacity-75' : ''
                            }`}
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <h3 className="text-base sm:text-lg font-bold leading-snug break-words">
                                  {menu.name}
                                </h3>
                                {!menu.is_available && (
                                  <span className="px-2 py-0.5 rounded-md bg-[#FEE2E2] text-[#991B1B] text-xs font-semibold">
                                    Habis
                                  </span>
                                )}
                              </div>

                              <p className="text-sm font-semibold text-[#6F2F14]">
                                {formatRupiah(menu.price)}
                              </p>

                              {menu.description && (
                                <p className="text-xs sm:text-sm text-[#7A4B35] leading-relaxed break-words">
                                  {menu.description}
                                </p>
                              )}

                              {inCartQty > 0 && (
                                <p className="text-xs font-semibold text-[#14532D] pt-1">
                                  Di keranjang: {inCartQty}
                                </p>
                              )}
                            </div>

                            <div className="w-24 sm:w-28 shrink-0 flex flex-col items-center">
                              {menu.image_url ? (
                                <img
                                  src={menu.image_url}
                                  alt={menu.name}
                                  loading="lazy"
                                  className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl object-cover border border-[#EAD6B8] bg-[#FDEFD3]"
                                />
                              ) : (
                                <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl border border-[#EAD6B8] bg-[#FDEFD3] flex items-center justify-center text-xs font-medium text-[#7A4B35] text-center px-2">
                                  Tanpa Foto
                                </div>
                              )}

                              {menu.is_available ? (
                                <button
                                  type="button"
                                  onClick={() => openItemSheet(menu)}
                                  className="-mt-4 min-h-[44px] min-w-[88px] px-4 rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] active:bg-[#E7AE18] text-[#6F2F14] border border-[#6F2F14]/15 font-bold text-xs sm:text-sm cursor-pointer"
                                >
                                  Tambah
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled
                                  className="-mt-4 min-h-[44px] min-w-[88px] px-4 rounded-full bg-[#EFE3CE] text-[#6B5344] font-semibold text-xs sm:text-sm cursor-not-allowed"
                                >
                                  Habis
                                </button>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                ))
              )}
            </div>
          </div>
        )}
      </main>

      {/* Floating Cart Bar (shadow used deliberately for foreground elevation, R-12) */}
      {totalItems > 0 && !isCartOpen && !detailMenu && (
        <div className="fixed bottom-0 inset-x-0 z-30 p-3 pointer-events-none">
          <div className="max-w-lg mx-auto pointer-events-auto">
            <button
              type="button"
              onClick={() => {
                setCheckoutError('');
                setIsCartOpen(true);
              }}
              className="w-full min-h-[56px] px-5 rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] border-2 border-[#6F2F14] shadow-lg flex items-center justify-between gap-3 font-bold cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 text-sm sm:text-base">
                <CartIcon className="w-5 h-5" />
                <span>Lihat Keranjang ({totalItems} item)</span>
              </span>
              <span className="text-sm sm:text-base">{formatRupiah(totalPrice)}</span>
            </button>
          </div>
        </div>
      )}

      {/* Screen 3: Item Detail & Custom Note Bottom Sheet */}
      {detailMenu && (
        <div
          className="fixed inset-0 z-40 bg-black/50 flex items-end justify-center"
          onClick={() => setDetailMenu(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="detail-sheet-title"
            className="bg-white w-full max-w-lg rounded-t-3xl p-5 shadow-2xl max-h-[90vh] overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="detail-sheet-title" className="text-2xl font-extrabold leading-tight">
                  {detailMenu.name}
                </h2>
                <p className="text-base font-semibold text-[#6F2F14] mt-0.5">
                  {formatRupiah(detailMenu.price)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailMenu(null)}
                aria-label="Tutup detail menu"
                className="w-11 h-11 rounded-full border border-[#EAD6B8] inline-flex items-center justify-center text-[#6F2F14] shrink-0 cursor-pointer"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            {detailMenu.image_url && (
              <img
                src={detailMenu.image_url}
                alt={detailMenu.name}
                className="w-full h-48 rounded-2xl object-cover border border-[#EAD6B8] bg-[#FDEFD3]"
              />
            )}

            {detailMenu.description && (
              <p className="text-sm text-[#7A4B35]">{detailMenu.description}</p>
            )}

            <form onSubmit={addDetailToCart} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="custom-note" className="text-sm font-semibold">
                    Catatan Kustom (opsional)
                  </label>
                  <span className="text-xs text-[#7A4B35]">{detailNote.length}/200</span>
                </div>
                <textarea
                  id="custom-note"
                  rows={2}
                  maxLength={200}
                  value={detailNote}
                  onChange={(e) => setDetailNote(e.target.value)}
                  placeholder="Contoh: es dipisah, gula sedikit"
                  className="w-full rounded-xl border border-[#D8BFA0] p-3 text-sm text-[#6F2F14] placeholder:text-[#7A4B35]"
                />
              </div>

              <div className="flex items-center justify-between rounded-2xl bg-[#FDEFD3] border border-[#EAD6B8] px-4 py-2.5">
                <span className="text-sm font-semibold">Jumlah</span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                    aria-label="Kurangi jumlah"
                    className="w-11 h-11 rounded-full bg-white border border-[#D8BFA0] font-bold text-lg cursor-pointer"
                  >
                    -
                  </button>
                  <span className="min-w-[28px] text-center font-bold text-base">
                    {detailQty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDetailQty((q) => Math.min(20, q + 1))}
                    aria-label="Tambah jumlah"
                    className="w-11 h-11 rounded-full bg-white border border-[#D8BFA0] font-bold text-lg cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="w-full min-h-[52px] rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-base cursor-pointer"
              >
                Tambah ke Keranjang ({formatRupiah(detailMenu.price * detailQty)})
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Screen 4: Cart & Checkout Sheet */}
      {isCartOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 flex items-end sm:items-center justify-center"
          onClick={() => !submitting && setIsCartOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cart-dialog-title"
            className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl max-h-[92vh] overflow-y-auto space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setIsCartOpen(false)}
                disabled={submitting}
                className="min-h-[44px] px-3 rounded-xl border border-[#EAD6B8] inline-flex items-center gap-1.5 text-sm font-semibold cursor-pointer"
              >
                <BackIcon className="w-4 h-4" />
                <span>Menu</span>
              </button>
              <h2 id="cart-dialog-title" className="text-2xl font-extrabold">
                Keranjang Anda
              </h2>
              <span className="text-sm font-bold px-3 py-2 rounded-xl bg-[#FDEFD3]">
                Meja {selectedTable}
              </span>
            </div>

            {cart.length === 0 ? (
              <div className="py-8 text-center space-y-3">
                <p className="font-semibold">Keranjang masih kosong.</p>
                <p className="text-sm text-[#7A4B35]">
                  Pilih makanan atau minuman dari daftar menu terlebih dahulu.
                </p>
                <button
                  type="button"
                  onClick={() => setIsCartOpen(false)}
                  className="min-h-[44px] px-5 rounded-full bg-[#FFC93C] text-[#6F2F14] font-bold text-sm cursor-pointer"
                >
                  Pilih Menu Sekarang
                </button>
              </div>
            ) : (
              <>
                <div className="space-y-3">
                  {cart.map((item) => (
                    <div
                      key={item.cart_key}
                      className="rounded-2xl border border-[#EAD6B8] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-bold text-base">{item.name}</h3>
                          <p className="text-sm text-[#7A4B35]">
                            {formatRupiah(item.price)} x {item.quantity} ={' '}
                            <strong className="text-[#6F2F14]">
                              {formatRupiah(item.price * item.quantity)}
                            </strong>
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.cart_key, -1)}
                            aria-label={`Kurangi ${item.name}`}
                            className="w-11 h-11 rounded-full bg-[#FDEFD3] border border-[#D8BFA0] font-bold cursor-pointer"
                          >
                            -
                          </button>
                          <span className="min-w-[24px] text-center font-bold text-sm">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.cart_key, 1)}
                            aria-label={`Tambah ${item.name}`}
                            className="w-11 h-11 rounded-full bg-[#FDEFD3] border border-[#D8BFA0] font-bold cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor={`note-${item.cart_key}`}
                          className="block text-xs font-semibold text-[#7A4B35] mb-1"
                        >
                          Catatan item ({(item.custom_note || '').length}/200)
                        </label>
                        <input
                          id={`note-${item.cart_key}`}
                          type="text"
                          maxLength={200}
                          value={item.custom_note || ''}
                          onChange={(e) => updateCartNote(item.cart_key, e.target.value)}
                          placeholder="Tambahkan catatan (misal: es dipisah)"
                          className="w-full min-h-[44px] rounded-xl border border-[#D8BFA0] px-3 text-sm text-[#6F2F14] placeholder:text-[#7A4B35]"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <fieldset className="space-y-2">
                  <legend className="text-sm font-semibold">Metode Pembayaran</legend>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('CASH');
                        sessionStorage.setItem(METHOD_STORAGE_KEY, 'CASH');
                      }}
                      className={`min-h-[48px] px-3 rounded-xl border-2 text-sm font-bold cursor-pointer ${
                        paymentMethod === 'CASH'
                          ? 'border-[#6F2F14] bg-[#FDEFD3]'
                          : 'border-[#EAD6B8] bg-white text-[#7A4B35]'
                      }`}
                    >
                      Tunai di Kasir
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentMethod('ONLINE');
                        sessionStorage.setItem(METHOD_STORAGE_KEY, 'ONLINE');
                      }}
                      className={`min-h-[48px] px-3 rounded-xl border-2 text-sm font-bold cursor-pointer ${
                        paymentMethod === 'ONLINE'
                          ? 'border-[#6F2F14] bg-[#FDEFD3]'
                          : 'border-[#EAD6B8] bg-white text-[#7A4B35]'
                      }`}
                    >
                      Bayar Online
                    </button>
                  </div>
                </fieldset>

                <div className="rounded-2xl bg-[#FDEFD3] border border-[#EAD6B8] p-4 flex items-center justify-between">
                  <span className="text-base font-semibold">Total Pembayaran</span>
                  <span className="text-xl font-extrabold">{formatRupiah(totalPrice)}</span>
                </div>

                {checkoutError && (
                  <div
                    role="alert"
                    className="rounded-xl bg-[#FEE2E2] border border-[#FCA5A5] p-3.5 text-sm font-medium text-[#991B1B]"
                  >
                    {checkoutError}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleCheckout}
                  disabled={submitting}
                  className="w-full min-h-[54px] rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] disabled:bg-[#EFE3CE] disabled:text-[#6B5344] text-[#6F2F14] font-bold text-base cursor-pointer"
                >
                  {submitting
                    ? 'Memproses Pesanan...'
                    : paymentMethod === 'CASH'
                      ? `Buat Pesanan Tunai (${formatRupiah(totalPrice)})`
                      : `Lanjut Bayar Online (${formatRupiah(totalPrice)})`}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
