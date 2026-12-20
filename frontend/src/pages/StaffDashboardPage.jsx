import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CloseIcon } from '../components/Icons.jsx';
import { TABLE_LIST, apiFetch, formatRupiah, formatTime } from '../lib/api.js';

function orderPriority(order) {
  if (
    order.payment_method === 'CASH' &&
    order.payment_status === 'UNPAID' &&
    order.order_status === 'PENDING'
  ) {
    return 0; // Highest priority: customer waiting at cashier counter to pay cash
  }
  if (order.payment_status === 'PAID' && order.order_status === 'PENDING') {
    return 1; // Paid, needs kitchen to start preparing
  }
  if (order.order_status === 'PREPARING') {
    return 2; // Currently in kitchen
  }
  if (
    order.payment_method === 'ONLINE' &&
    order.payment_status === 'UNPAID' &&
    order.order_status === 'PENDING'
  ) {
    return 3; // Waiting online payment
  }
  return 4; // Completed or Cancelled
}

export default function StaffDashboardPage() {
  const [authChecking, setAuthChecking] = useState(true);
  const [staffUser, setStaffUser] = useState(null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  const [activeTab, setActiveTab] = useState('orders');

  // Orders state
  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState('');
  const [tableFilter, setTableFilter] = useState('');
  const [queueView, setQueueView] = useState('actionable');
  const [busyOrderCode, setBusyOrderCode] = useState('');
  const [confirmCancelCode, setConfirmCancelCode] = useState('');
  const [actionBanner, setActionBanner] = useState('');

  // Menus state
  const [menus, setMenus] = useState([]);
  const [menusLoading, setMenusLoading] = useState(false);
  const [menusError, setMenusError] = useState('');

  // Edit Cash Order Items Modal
  const [editingOrder, setEditingOrder] = useState(null);
  const [draftOrderItems, setDraftOrderItems] = useState([]);
  const [addMenuId, setAddMenuId] = useState('');
  const [savingOrderItems, setSavingOrderItems] = useState(false);
  const [editOrderError, setEditOrderError] = useState('');

  // Menu CRUD Modal
  const [menuModalOpen, setMenuModalOpen] = useState(false);
  const [editingMenu, setEditingMenu] = useState(null);
  const [menuForm, setMenuForm] = useState({
    name: '',
    category: 'Kopi',
    price: '',
    description: '',
    image_url: '',
    is_available: true,
  });
  const [selectedFile, setSelectedFile] = useState(null);
  const [filePreview, setFilePreview] = useState('');
  const [savingMenu, setSavingMenu] = useState(false);
  const [menuFormError, setMenuFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  useEffect(() => {
    apiFetch('/api/orders/auth/me')
      .then((data) => setStaffUser(data.username))
      .catch(() => setStaffUser(null))
      .finally(() => setAuthChecking(false));
  }, []);

  const loadOrders = useCallback(
    async (silent = false) => {
      if (!silent) setOrdersLoading(true);
      try {
        const qs = tableFilter ? `?table=${encodeURIComponent(tableFilter)}` : '';
        const data = await apiFetch(`/api/orders${qs}`);
        setOrders(Array.isArray(data.orders) ? data.orders : []);
        setOrdersError('');
      } catch (err) {
        if (err.status === 401) {
          setStaffUser(null);
          return;
        }
        if (!silent) setOrdersError(err.message || 'Gagal memuat daftar pesanan.');
      } finally {
        if (!silent) setOrdersLoading(false);
      }
    },
    [tableFilter]
  );

  const loadMenus = useCallback(async () => {
    setMenusLoading(true);
    try {
      const data = await apiFetch('/api/menus/all');
      setMenus(Array.isArray(data.menus) ? data.menus : []);
      setMenusError('');
    } catch (err) {
      if (err.status === 401) {
        setStaffUser(null);
        return;
      }
      setMenusError(err.message || 'Gagal memuat katalog menu.');
    } finally {
      setMenusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!staffUser) return undefined;
    loadOrders(false);
    loadMenus();
    const timer = setInterval(() => {
      loadOrders(true);
    }, 10_000);
    return () => clearInterval(timer);
  }, [staffUser, loadOrders, loadMenus]);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (editingOrder && !savingOrderItems) setEditingOrder(null);
        if (menuModalOpen && !savingMenu) setMenuModalOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingOrder, savingOrderItems, menuModalOpen, savingMenu]);

  useEffect(() => {
    return () => {
      if (filePreview) URL.revokeObjectURL(filePreview);
    };
  }, [filePreview]);

  async function handleLogin(e) {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError('');
    try {
      const data = await apiFetch('/api/orders/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setStaffUser(data.username);
      setPassword('');
    } catch (err) {
      setLoginError(err.message || 'Gagal masuk.');
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleLogout() {
    await apiFetch('/api/orders/auth/logout', { method: 'POST' }).catch(() => {});
    setStaffUser(null);
  }

  async function runOrderAction(orderCode, fn, successText) {
    setBusyOrderCode(orderCode);
    setActionBanner('');
    try {
      await fn();
      if (successText) setActionBanner(successText);
      await loadOrders(true);
    } catch (err) {
      setActionBanner(`Gagal pada ${orderCode}: ${err.message}`);
    } finally {
      setBusyOrderCode('');
      setConfirmCancelCode('');
    }
  }

  function openEditOrderModal(order) {
    const availableMenus = menus.filter((m) => m.is_available);
    setEditingOrder(order);
    setDraftOrderItems(
      order.items.map((it, idx) => ({
        row_key: `${it.menu_id}-${idx}`,
        menu_id: it.menu_id,
        name: it.menu_name_snapshot,
        price: it.price_at_order,
        quantity: it.quantity,
        custom_note: it.custom_note || '',
      }))
    );
    setAddMenuId(availableMenus[0] ? String(availableMenus[0].id) : '');
    setEditOrderError('');
  }

  function addItemToDraftOrder() {
    const found = menus.find((m) => String(m.id) === String(addMenuId) && m.is_available);
    if (!found) return;
    setDraftOrderItems((prev) => [
      ...prev,
      {
        row_key: `${found.id}-${Date.now()}`,
        menu_id: found.id,
        name: found.name,
        price: found.price,
        quantity: 1,
        custom_note: '',
      },
    ]);
  }

  function changeDraftQty(rowKey, delta) {
    setDraftOrderItems((prev) =>
      prev
        .map((it) =>
          it.row_key === rowKey
            ? { ...it, quantity: Math.min(20, it.quantity + delta) }
            : it
        )
        .filter((it) => it.quantity > 0)
    );
  }

  async function saveEditedOrderItems(e) {
    e.preventDefault();
    if (!editingOrder || draftOrderItems.length === 0) {
      setEditOrderError('Pesanan harus memiliki minimal 1 item.');
      return;
    }
    setSavingOrderItems(true);
    setEditOrderError('');
    try {
      await apiFetch(`/api/orders/${encodeURIComponent(editingOrder.order_code)}/items`, {
        method: 'PUT',
        body: JSON.stringify({
          items: draftOrderItems.map((it) => ({
            menu_id: Number(it.menu_id),
            quantity: Number(it.quantity),
            custom_note: it.custom_note?.trim() || null,
          })),
        }),
      });
      setEditingOrder(null);
      setActionBanner(`Isi pesanan ${editingOrder.order_code} berhasil diperbarui.`);
      await loadOrders(true);
    } catch (err) {
      setEditOrderError(err.message || 'Gagal menyimpan perubahan pesanan.');
    } finally {
      setSavingOrderItems(false);
    }
  }

  function openCreateMenuModal() {
    setEditingMenu(null);
    setMenuForm({
      name: '',
      category: 'Kopi',
      price: '',
      description: '',
      image_url: '',
      is_available: true,
    });
    if (filePreview) URL.revokeObjectURL(filePreview);
    setSelectedFile(null);
    setFilePreview('');
    setMenuFormError('');
    setMenuModalOpen(true);
  }

  function openEditMenuModal(menu) {
    setEditingMenu(menu);
    setMenuForm({
      name: menu.name,
      category: menu.category,
      price: String(menu.price),
      description: menu.description || '',
      image_url: menu.image_url || '',
      is_available: Boolean(menu.is_available),
    });
    if (filePreview) URL.revokeObjectURL(filePreview);
    setSelectedFile(null);
    setFilePreview('');
    setMenuFormError('');
    setMenuModalOpen(true);
  }

  function handleFileChange(e) {
    const file = e.target.files?.[0] || null;
    if (filePreview) URL.revokeObjectURL(filePreview);
    if (!file) {
      setSelectedFile(null);
      setFilePreview('');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setMenuFormError('Ukuran foto maksimal 2 MB.');
      e.target.value = '';
      setSelectedFile(null);
      setFilePreview('');
      return;
    }
    setMenuFormError('');
    setSelectedFile(file);
    setFilePreview(URL.createObjectURL(file));
  }

  async function handleSaveMenu(e) {
    e.preventDefault();
    const numericPrice = Number(menuForm.price);
    if (!Number.isInteger(numericPrice) || numericPrice < 500) {
      setMenuFormError('Masukkan harga bulat minimal Rp500.');
      return;
    }
    setSavingMenu(true);
    setMenuFormError('');
    try {
      const payload = {
        name: menuForm.name.trim(),
        category: menuForm.category.trim(),
        price: numericPrice,
        description: menuForm.description.trim() || null,
        image_url: menuForm.image_url.trim() || null,
        is_available: Boolean(menuForm.is_available),
      };

      let targetId = editingMenu?.id;
      if (editingMenu) {
        await apiFetch(`/api/menus/${editingMenu.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        const created = await apiFetch('/api/menus', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        targetId = created.menu.id;
      }

      if (selectedFile && targetId) {
        const fd = new FormData();
        fd.append('image', selectedFile);
        await apiFetch(`/api/menus/${targetId}/image`, {
          method: 'POST',
          body: fd,
        });
      }

      setMenuModalOpen(false);
      await loadMenus();
    } catch (err) {
      setMenuFormError(err.message || 'Gagal menyimpan menu.');
    } finally {
      setSavingMenu(false);
    }
  }

  async function toggleMenuAvailability(menu) {
    try {
      await apiFetch(`/api/menus/${menu.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_available: !menu.is_available }),
      });
      await loadMenus();
    } catch (err) {
      setMenusError(err.message || 'Gagal mengubah status ketersediaan.');
    }
  }

  async function handleDeleteMenu(id) {
    try {
      await apiFetch(`/api/menus/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      await loadMenus();
    } catch (err) {
      setMenusError(err.message || 'Gagal menghapus menu.');
    }
  }

  const sortedFilteredOrders = useMemo(() => {
    const filtered = orders.filter((o) => {
      const isDone = o.order_status === 'COMPLETED' || o.order_status === 'CANCELLED';
      if (queueView === 'actionable') return !isDone;
      if (queueView === 'history') return isDone;
      return true;
    });
    return [...filtered].sort((a, b) => {
      const pa = orderPriority(a);
      const pb = orderPriority(b);
      if (pa !== pb) return pa - pb;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [orders, queueView]);

  const unpaidCashCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.payment_method === 'CASH' &&
          o.payment_status === 'UNPAID' &&
          o.order_status === 'PENDING'
      ).length,
    [orders]
  );

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#FDEFD3] text-[#6F2F14] flex items-center justify-center p-4">
        <p className="font-semibold">Memeriksa sesi staf Cafenan 23...</p>
      </div>
    );
  }

  if (!staffUser) {
    return (
      <div className="min-h-screen bg-[#FDEFD3] text-[#6F2F14] flex flex-col justify-center p-4">
        <div className="max-w-sm w-full mx-auto bg-white rounded-3xl border border-[#EAD6B8] p-6 space-y-5">
          <div className="flex items-center gap-3">
            <img
              src="/images/logo.webp"
              alt="Logo Cafenan 23"
              className="w-12 h-12 rounded-xl object-cover border border-[#EAD6B8]"
            />
            <div>
              <h1 className="text-2xl font-extrabold leading-tight">Staf Cafenan 23</h1>
              <p className="text-xs text-[#7A4B35]">Kasir, dapur, dan kelola menu</p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="staff-username" className="block text-sm font-semibold mb-1">
                Username
              </label>
              <input
                id="staff-username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Contoh: admin"
                className="w-full min-h-[46px] rounded-xl border border-[#D8BFA0] px-3.5 text-sm"
              />
            </div>

            <div>
              <label htmlFor="staff-password" className="block text-sm font-semibold mb-1">
                Password
              </label>
              <input
                id="staff-password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password staf"
                className="w-full min-h-[46px] rounded-xl border border-[#D8BFA0] px-3.5 text-sm"
              />
            </div>

            {loginError && (
              <p
                role="alert"
                className="rounded-xl bg-[#FEE2E2] border border-[#FCA5A5] p-3 text-sm font-medium text-[#991B1B]"
              >
                {loginError}
              </p>
            )}

            <button
              type="submit"
              disabled={loginBusy}
              className="w-full min-h-[48px] rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-sm cursor-pointer"
            >
              {loginBusy ? 'Memverifikasi...' : 'Masuk Layar Staf'}
            </button>
          </form>

          <Link
            to="/"
            className="block text-center min-h-[44px] leading-[44px] text-sm font-medium text-[#7A4B35] underline underline-offset-4"
          >
            Kembali ke Menu Pelanggan
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FDEFD3] text-[#6F2F14] pb-12">
      <header className="bg-white border-b border-[#EAD6B8] sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/images/logo.webp"
              alt="Logo Cafenan 23"
              className="w-10 h-10 rounded-xl object-cover border border-[#EAD6B8]"
            />
            <div>
              <h1 className="text-xl font-extrabold leading-none">Cafenan 23 • Kasir & Dapur</h1>
              <p className="text-xs text-[#7A4B35] mt-0.5">Masuk sebagai {staffUser}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/"
              className="min-h-[44px] px-3.5 rounded-xl border border-[#EAD6B8] inline-flex items-center text-xs sm:text-sm font-semibold"
            >
              Lihat Menu Publik
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[44px] px-4 rounded-xl bg-[#FDEFD3] border border-[#D8BFA0] text-xs sm:text-sm font-bold cursor-pointer"
            >
              Keluar
            </button>
          </div>
        </div>

        <div className="max-w-5xl mx-auto px-4 pb-3 flex gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`min-h-[44px] px-4 rounded-full text-sm font-bold cursor-pointer ${
              activeTab === 'orders'
                ? 'bg-[#6F2F14] text-[#FDEFD3]'
                : 'bg-[#FDEFD3] text-[#6F2F14]'
            }`}
          >
            Antrean Pesanan {unpaidCashCount > 0 ? `(${unpaidCashCount} tunai)` : ''}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('menus')}
            className={`min-h-[44px] px-4 rounded-full text-sm font-bold cursor-pointer ${
              activeTab === 'menus'
                ? 'bg-[#6F2F14] text-[#FDEFD3]'
                : 'bg-[#FDEFD3] text-[#6F2F14]'
            }`}
          >
            Kelola Menu ({menus.length})
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-5">
        {activeTab === 'orders' ? (
          <section className="space-y-4">
            <div className="bg-white rounded-2xl border border-[#EAD6B8] p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="filter-table" className="text-sm font-semibold">
                  Meja:
                </label>
                <select
                  id="filter-table"
                  value={tableFilter}
                  onChange={(e) => setTableFilter(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-[#D8BFA0] px-3 text-sm font-semibold bg-white"
                >
                  <option value="">Semua Meja</option>
                  {TABLE_LIST.map((t) => (
                    <option key={t} value={t}>
                      Meja {t}
                    </option>
                  ))}
                </select>

                <div className="flex rounded-xl border border-[#EAD6B8] p-1 bg-[#FDEFD3]">
                  {[
                    { id: 'actionable', label: 'Aktif' },
                    { id: 'all', label: 'Semua' },
                    { id: 'history', label: 'Selesai / Batal' },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setQueueView(tab.id)}
                      className={`min-h-[38px] px-3 rounded-lg text-xs sm:text-sm font-bold cursor-pointer ${
                        queueView === tab.id ? 'bg-white text-[#6F2F14]' : 'text-[#7A4B35]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => loadOrders(false)}
                className="min-h-[44px] px-4 rounded-xl border border-[#D8BFA0] text-sm font-semibold cursor-pointer"
              >
                Segarkan Sekarang
              </button>
            </div>

            {actionBanner && (
              <p
                role="status"
                className="rounded-xl bg-white border border-[#6F2F14] px-4 py-3 text-sm font-semibold"
              >
                {actionBanner}
              </p>
            )}

            {ordersLoading ? (
              <div className="bg-white rounded-2xl border border-[#EAD6B8] p-6 text-center">
                <p className="font-semibold">Memuat antrean pesanan masuk...</p>
              </div>
            ) : ordersError ? (
              <div className="bg-white rounded-2xl border border-[#EAD6B8] p-6 text-center space-y-3">
                <p className="font-semibold text-[#991B1B]">{ordersError}</p>
                <button
                  type="button"
                  onClick={() => loadOrders(false)}
                  className="min-h-[44px] px-5 rounded-full bg-[#FFC93C] text-[#6F2F14] font-bold text-sm cursor-pointer"
                >
                  Coba Muat Ulang
                </button>
              </div>
            ) : sortedFilteredOrders.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#EAD6B8] p-8 text-center space-y-2">
                <p className="font-bold text-lg">Tidak ada pesanan pada filter ini.</p>
                <p className="text-sm text-[#7A4B35]">
                  Pesanan baru dari QR meja akan muncul otomatis setiap 10 detik, atau ubah filter
                  ke &ldquo;Semua&rdquo; untuk melihat riwayat.
                </p>
              </div>
            ) : (
              <div className="space-y-3.5">
                {sortedFilteredOrders.map((order) => {
                  const isBusy = busyOrderCode === order.order_code;
                  const isCashUnpaid =
                    order.payment_method === 'CASH' &&
                    order.payment_status === 'UNPAID' &&
                    order.order_status === 'PENDING';
                  const isOnlineUnpaid =
                    order.payment_method === 'ONLINE' &&
                    order.payment_status === 'UNPAID' &&
                    order.order_status === 'PENDING';

                  return (
                    <article
                      key={order.order_code}
                      className={`bg-white rounded-2xl p-4 space-y-3 ${
                        isCashUnpaid
                          ? 'border-2 border-[#6F2F14]'
                          : 'border border-[#EAD6B8]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-3 py-1 rounded-xl bg-[#6F2F14] text-[#FDEFD3] font-extrabold text-base">
                            Meja {order.table_number}
                          </span>
                          <span className="font-bold text-sm sm:text-base">{order.order_code}</span>
                          <span className="text-xs text-[#7A4B35]">
                            {formatTime(order.created_at)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2.5 py-1 rounded-md text-xs font-bold ${
                              order.payment_status === 'PAID'
                                ? 'bg-[#DCFCE7] text-[#14532D]'
                                : order.payment_status === 'FAILED'
                                  ? 'bg-[#FEE2E2] text-[#991B1B]'
                                  : 'bg-[#FEF3C7] text-[#78350F]'
                            }`}
                          >
                            {order.payment_method === 'CASH' ? 'TUNAI' : 'ONLINE'} •{' '}
                            {order.payment_status}
                          </span>

                          <span
                            className={`px-2.5 py-1 rounded-md text-xs font-bold ${
                              order.order_status === 'COMPLETED'
                                ? 'bg-[#DCFCE7] text-[#14532D]'
                                : order.order_status === 'CANCELLED'
                                  ? 'bg-[#FEE2E2] text-[#991B1B]'
                                  : order.order_status === 'PREPARING'
                                    ? 'bg-[#FDEFD3] text-[#6F2F14] border border-[#6F2F14]'
                                    : 'bg-[#F3E8D2] text-[#6F2F14]'
                            }`}
                          >
                            Dapur: {order.order_status}
                          </span>
                        </div>
                      </div>

                      <ul className="space-y-1.5 border-y border-[#EAD6B8] py-2.5">
                        {order.items.map((it) => (
                          <li key={it.id} className="text-sm">
                            <div className="flex justify-between gap-2">
                              <span className="font-semibold">
                                {it.quantity}x {it.menu_name_snapshot}
                              </span>
                              <span className="text-[#7A4B35]">
                                {formatRupiah(it.price_at_order * it.quantity)}
                              </span>
                            </div>
                            {it.custom_note && (
                              <p className="text-xs font-semibold text-[#6F2F14] bg-[#FDEFD3] rounded-md px-2 py-1 mt-1 inline-block">
                                Catatan: {it.custom_note}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <p className="text-base font-extrabold">
                          Total: {formatRupiah(order.total_amount)}
                        </p>

                        <div className="flex flex-wrap items-center gap-2">
                          {isCashUnpaid && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  runOrderAction(
                                    order.order_code,
                                    () =>
                                      apiFetch(
                                        `/api/orders/${encodeURIComponent(order.order_code)}/confirm-cash`,
                                        { method: 'POST' }
                                      ),
                                    `Pembayaran tunai Meja ${order.table_number} (${order.order_code}) diterima.`
                                  )
                                }
                                className="min-h-[44px] px-4 rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-sm cursor-pointer"
                              >
                                Terima Tunai
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openEditOrderModal(order)}
                                className="min-h-[44px] px-4 rounded-xl border border-[#6F2F14] text-[#6F2F14] font-bold text-sm cursor-pointer"
                              >
                                Ubah Pesanan
                              </button>
                            </>
                          )}

                          {isOnlineUnpaid && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                runOrderAction(
                                  order.order_code,
                                  () =>
                                    apiFetch(
                                      `/api/orders/${encodeURIComponent(order.order_code)}/sync-payment`,
                                      { method: 'POST' }
                                    ),
                                  `Status bayar ${order.order_code} disinkronkan dari Midtrans.`
                                )
                              }
                              className="min-h-[44px] px-4 rounded-xl border border-[#6F2F14] font-bold text-sm cursor-pointer"
                            >
                              Sync Bayar
                            </button>
                          )}

                          {order.payment_status === 'PAID' && order.order_status === 'PENDING' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                runOrderAction(
                                  order.order_code,
                                  () =>
                                    apiFetch(
                                      `/api/orders/${encodeURIComponent(order.order_code)}/status`,
                                      {
                                        method: 'PATCH',
                                        body: JSON.stringify({ order_status: 'PREPARING' }),
                                      }
                                    ),
                                  `Pesanan ${order.order_code} mulai diproses dapur.`
                                )
                              }
                              className="min-h-[44px] px-4 rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-sm cursor-pointer"
                            >
                              Mulai Masak
                            </button>
                          )}

                          {order.order_status === 'PREPARING' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                runOrderAction(
                                  order.order_code,
                                  () =>
                                    apiFetch(
                                      `/api/orders/${encodeURIComponent(order.order_code)}/status`,
                                      {
                                        method: 'PATCH',
                                        body: JSON.stringify({ order_status: 'COMPLETED' }),
                                      }
                                    ),
                                  `Pesanan ${order.order_code} selesai disajikan.`
                                )
                              }
                              className="min-h-[44px] px-4 rounded-full bg-[#6F2F14] text-[#FDEFD3] font-bold text-sm cursor-pointer"
                            >
                              Tandai Selesai
                            </button>
                          )}

                          {order.order_status === 'PENDING' &&
                            (confirmCancelCode === order.order_code ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    runOrderAction(
                                      order.order_code,
                                      () =>
                                        apiFetch(
                                          `/api/orders/${encodeURIComponent(order.order_code)}/status`,
                                          {
                                            method: 'PATCH',
                                            body: JSON.stringify({ order_status: 'CANCELLED' }),
                                          }
                                        ),
                                      `Pesanan ${order.order_code} dibatalkan.`
                                    )
                                  }
                                  className="min-h-[44px] px-3 rounded-xl bg-[#991B1B] text-white font-bold text-xs cursor-pointer"
                                >
                                  Ya, Batalkan
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCancelCode('')}
                                  className="min-h-[44px] px-3 rounded-xl border border-[#D8BFA0] text-xs font-semibold cursor-pointer"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmCancelCode(order.order_code)}
                                className="min-h-[44px] px-3.5 rounded-xl border border-[#FCA5A5] text-[#991B1B] font-semibold text-xs cursor-pointer"
                              >
                                Batalkan
                              </button>
                            ))}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          /* Tab 2: Menu Management */
          <section className="space-y-4">
            <div className="bg-white rounded-2xl border border-[#EAD6B8] p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-extrabold">Katalog Menu Cafenan 23</h2>
                <p className="text-xs sm:text-sm text-[#7A4B35]">
                  Unggah foto menu (otomatis dikonversi ke WebP), ubah harga, atau tandai habis.
                </p>
              </div>
              <button
                type="button"
                onClick={openCreateMenuModal}
                className="min-h-[46px] px-5 rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-sm cursor-pointer"
              >
                Tambah Menu Baru
              </button>
            </div>

            {menusError && (
              <div
                role="alert"
                className="rounded-xl bg-[#FEE2E2] border border-[#FCA5A5] p-3.5 text-sm font-medium text-[#991B1B]"
              >
                {menusError}
              </div>
            )}

            {menusLoading ? (
              <div className="bg-white rounded-2xl border border-[#EAD6B8] p-6 text-center">
                <p className="font-semibold">Memuat daftar menu...</p>
              </div>
            ) : menus.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#EAD6B8] p-8 text-center space-y-3">
                <p className="font-bold text-lg">Katalog menu masih kosong.</p>
                <button
                  type="button"
                  onClick={openCreateMenuModal}
                  className="min-h-[44px] px-5 rounded-full bg-[#FFC93C] text-[#6F2F14] font-bold text-sm cursor-pointer"
                >
                  Tambah Menu Pertama
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {menus.map((menu) => (
                  <article
                    key={menu.id}
                    className="bg-white rounded-2xl border border-[#EAD6B8] p-4 flex gap-3.5"
                  >
                    {menu.image_url ? (
                      <img
                        src={menu.image_url}
                        alt={menu.name}
                        className="w-24 h-24 rounded-2xl object-cover border border-[#EAD6B8] bg-[#FDEFD3] shrink-0"
                      />
                    ) : (
                      <div className="w-24 h-24 rounded-2xl border border-[#EAD6B8] bg-[#FDEFD3] shrink-0 flex items-center justify-center text-xs text-[#7A4B35] text-center px-2">
                        Tanpa Foto
                      </div>
                    )}

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-xs font-semibold text-[#7A4B35]">
                            {menu.category}
                          </span>
                          <h3 className="font-bold text-base truncate">{menu.name}</h3>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-xs font-bold shrink-0 ${
                            menu.is_available
                              ? 'bg-[#DCFCE7] text-[#14532D]'
                              : 'bg-[#FEE2E2] text-[#991B1B]'
                          }`}
                        >
                          {menu.is_available ? 'Tersedia' : 'Habis'}
                        </span>
                      </div>

                      <p className="text-sm font-bold">{formatRupiah(menu.price)}</p>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => toggleMenuAvailability(menu)}
                          className="min-h-[44px] px-3 rounded-xl bg-[#FDEFD3] border border-[#D8BFA0] text-xs font-bold cursor-pointer"
                        >
                          {menu.is_available ? 'Tandai Habis' : 'Aktifkan'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditMenuModal(menu)}
                          className="min-h-[44px] px-3 rounded-xl border border-[#6F2F14] text-xs font-bold cursor-pointer"
                        >
                          Ubah / Foto
                        </button>
                        {confirmDeleteId === menu.id ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleDeleteMenu(menu.id)}
                              className="min-h-[44px] px-3 rounded-xl bg-[#991B1B] text-white text-xs font-bold cursor-pointer"
                            >
                              Ya, Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[44px] px-2.5 rounded-xl border border-[#D8BFA0] text-xs font-semibold cursor-pointer"
                            >
                              Batal
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(menu.id)}
                            className="min-h-[44px] px-3 rounded-xl border border-[#FCA5A5] text-[#991B1B] text-xs font-semibold cursor-pointer"
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Modal: Edit Unpaid Cash Order Items */}
      {editingOrder && (
        <div
          className="fixed inset-0 z-40 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !savingOrderItems && setEditingOrder(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-order-title"
            className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl max-h-[92vh] overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="edit-order-title" className="text-xl font-extrabold">
                  Ubah Pesanan Meja {editingOrder.table_number}
                </h2>
                <p className="text-xs text-[#7A4B35]">{editingOrder.order_code} (Tunai • UNPAID)</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                aria-label="Tutup modal ubah pesanan"
                className="w-11 h-11 rounded-full border border-[#EAD6B8] inline-flex items-center justify-center cursor-pointer"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={saveEditedOrderItems} className="space-y-4">
              <div className="space-y-2.5">
                {draftOrderItems.map((it) => (
                  <div
                    key={it.row_key}
                    className="rounded-xl border border-[#EAD6B8] p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-sm">{it.name}</p>
                        <p className="text-xs text-[#7A4B35]">{formatRupiah(it.price)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => changeDraftQty(it.row_key, -1)}
                          aria-label={`Kurangi ${it.name}`}
                          className="w-11 h-11 rounded-full bg-[#FDEFD3] border border-[#D8BFA0] font-bold cursor-pointer"
                        >
                          -
                        </button>
                        <span className="min-w-[24px] text-center font-bold text-sm">
                          {it.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => changeDraftQty(it.row_key, 1)}
                          aria-label={`Tambah ${it.name}`}
                          className="w-11 h-11 rounded-full bg-[#FDEFD3] border border-[#D8BFA0] font-bold cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      maxLength={200}
                      value={it.custom_note}
                      onChange={(e) =>
                        setDraftOrderItems((prev) =>
                          prev.map((row) =>
                            row.row_key === it.row_key
                              ? { ...row, custom_note: e.target.value }
                              : row
                          )
                        )
                      }
                      placeholder="Catatan dapur (opsional)"
                      aria-label={`Catatan untuk ${it.name}`}
                      className="w-full min-h-[44px] rounded-xl border border-[#D8BFA0] px-3 text-xs"
                    />
                  </div>
                ))}
              </div>

              <div className="rounded-xl bg-[#FDEFD3] border border-[#EAD6B8] p-3 space-y-2">
                <label htmlFor="add-menu-select" className="block text-xs font-bold">
                  Tambah Menu Lain ke Pesanan Ini
                </label>
                <div className="flex gap-2">
                  <select
                    id="add-menu-select"
                    value={addMenuId}
                    onChange={(e) => setAddMenuId(e.target.value)}
                    className="flex-1 min-h-[44px] rounded-xl border border-[#D8BFA0] bg-white px-3 text-sm"
                  >
                    {menus
                      .filter((m) => m.is_available)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({formatRupiah(m.price)})
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    onClick={addItemToDraftOrder}
                    className="min-h-[44px] px-4 rounded-xl bg-[#6F2F14] text-[#FDEFD3] font-bold text-xs cursor-pointer"
                  >
                    Tambahkan
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between font-bold text-base">
                <span>Perkiraan Total Baru</span>
                <span>
                  {formatRupiah(
                    draftOrderItems.reduce((sum, it) => sum + it.price * it.quantity, 0)
                  )}
                </span>
              </div>

              {editOrderError && (
                <p
                  role="alert"
                  className="rounded-xl bg-[#FEE2E2] border border-[#FCA5A5] p-3 text-xs font-semibold text-[#991B1B]"
                >
                  {editOrderError}
                </p>
              )}

              <button
                type="submit"
                disabled={savingOrderItems || draftOrderItems.length === 0}
                className="w-full min-h-[48px] rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-sm cursor-pointer"
              >
                {savingOrderItems ? 'Menyimpan...' : 'Simpan Perubahan Pesanan'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Create / Edit Menu + WebP Photo Upload */}
      {menuModalOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !savingMenu && setMenuModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="menu-modal-title"
            className="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl max-h-[92vh] overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 id="menu-modal-title" className="text-xl font-extrabold">
                {editingMenu ? `Ubah Menu: ${editingMenu.name}` : 'Tambah Menu Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setMenuModalOpen(false)}
                aria-label="Tutup form menu"
                className="w-11 h-11 rounded-full border border-[#EAD6B8] inline-flex items-center justify-center cursor-pointer"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveMenu} className="space-y-3.5">
              <div>
                <label htmlFor="menu-name" className="block text-sm font-semibold mb-1">
                  Nama Menu
                </label>
                <input
                  id="menu-name"
                  type="text"
                  required
                  maxLength={100}
                  value={menuForm.name}
                  onChange={(e) => setMenuForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Contoh: Es Kopi Susu Gula Aren"
                  className="w-full min-h-[44px] rounded-xl border border-[#D8BFA0] px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="menu-category" className="block text-sm font-semibold mb-1">
                    Kategori
                  </label>
                  <input
                    id="menu-category"
                    type="text"
                    list="category-suggestions"
                    required
                    maxLength={50}
                    value={menuForm.category}
                    onChange={(e) => setMenuForm((f) => ({ ...f, category: e.target.value }))}
                    placeholder="Contoh: Kopi"
                    className="w-full min-h-[44px] rounded-xl border border-[#D8BFA0] px-3 text-sm"
                  />
                  <datalist id="category-suggestions">
                    <option value="Kopi" />
                    <option value="Non-Kopi" />
                    <option value="Roti & Pastry" />
                    <option value="Camilan" />
                  </datalist>
                </div>

                <div>
                  <label htmlFor="menu-price" className="block text-sm font-semibold mb-1">
                    Harga (Rupiah)
                  </label>
                  <input
                    id="menu-price"
                    type="number"
                    required
                    min={500}
                    max={10000000}
                    step={500}
                    value={menuForm.price}
                    onChange={(e) => setMenuForm((f) => ({ ...f, price: e.target.value }))}
                    placeholder="Contoh: 22000"
                    className="w-full min-h-[44px] rounded-xl border border-[#D8BFA0] px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="menu-desc" className="block text-sm font-semibold mb-1">
                  Deskripsi Singkat (opsional)
                </label>
                <textarea
                  id="menu-desc"
                  rows={2}
                  maxLength={255}
                  value={menuForm.description}
                  onChange={(e) => setMenuForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Contoh: Espresso dengan susu dingin dan gula aren"
                  className="w-full rounded-xl border border-[#D8BFA0] p-3 text-sm"
                />
              </div>

              <div className="rounded-2xl bg-[#FDEFD3] border border-[#EAD6B8] p-3.5 space-y-2.5">
                <label htmlFor="menu-photo-file" className="block text-sm font-bold">
                  Ganti Foto via Upload (otomatis dikonversi ke WebP)
                </label>
                <input
                  id="menu-photo-file"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="block w-full text-xs text-[#6F2F14] file:mr-3 file:min-h-[40px] file:px-4 file:rounded-full file:border-0 file:bg-[#6F2F14] file:text-[#FDEFD3] file:font-semibold file:cursor-pointer"
                />
                <p className="text-xs text-[#7A4B35]">
                  JPG, PNG, atau WebP maksimal 2 MB. Dikecilkan ke maks 800 px format WebP.
                </p>

                {(filePreview || menuForm.image_url) && (
                  <img
                    src={filePreview || menuForm.image_url}
                    alt="Pratinjau foto menu"
                    className="w-28 h-28 rounded-2xl object-cover border border-[#D8BFA0] bg-white"
                  />
                )}

                <div>
                  <label htmlFor="menu-image-url" className="block text-xs font-semibold mb-1">
                    Atau tempel URL Gambar secara manual (opsional)
                  </label>
                  <input
                    id="menu-image-url"
                    type="text"
                    maxLength={255}
                    value={menuForm.image_url}
                    onChange={(e) => setMenuForm((f) => ({ ...f, image_url: e.target.value }))}
                    placeholder="/images/menu/kopi-susu.webp"
                    className="w-full min-h-[44px] rounded-xl border border-[#D8BFA0] bg-white px-3 text-xs"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 min-h-[44px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={menuForm.is_available}
                  onChange={(e) =>
                    setMenuForm((f) => ({ ...f, is_available: e.target.checked }))
                  }
                  className="w-5 h-5 accent-[#6F2F14]"
                />
                <span className="text-sm font-semibold">Menu tersedia untuk dipesan</span>
              </label>

              {menuFormError && (
                <p
                  role="alert"
                  className="rounded-xl bg-[#FEE2E2] border border-[#FCA5A5] p-3 text-xs font-semibold text-[#991B1B]"
                >
                  {menuFormError}
                </p>
              )}

              <button
                type="submit"
                disabled={savingMenu}
                className="w-full min-h-[48px] rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-sm cursor-pointer"
              >
                {savingMenu ? 'Menyimpan...' : 'Simpan Menu'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
