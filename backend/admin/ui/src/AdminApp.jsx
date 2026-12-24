import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DailySummaryTab from './components/DailySummaryTab.jsx';
import { CloseIcon } from './components/Icons.jsx';
import QrTablesTab from './components/QrTablesTab.jsx';
import { TABLE_LIST, apiFetch, formatRupiah, formatTime } from './lib/api.js';
import { playNewOrderChime } from './lib/cashierTools.js';

function orderPriority(order) {
  if (
    order.payment_method === 'CASH' &&
    order.payment_status === 'UNPAID' &&
    order.order_status === 'PENDING'
  ) {
    return 0;
  }
  if (order.payment_status === 'PAID' && order.order_status === 'PENDING') {
    return 1;
  }
  if (order.order_status === 'PREPARING') {
    return 2;
  }
  if (
    order.payment_method === 'ONLINE' &&
    order.payment_status === 'UNPAID' &&
    order.order_status === 'PENDING'
  ) {
    return 3;
  }
  return 4;
}

export default function AdminApp() {
  const [authChecking, setAuthChecking] = useState(true);
  const [staffUser, setStaffUser] = useState(null);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  const [activeTab, setActiveTab] = useState('orders');

  // Sound notification & print state
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try {
      return localStorage.getItem('cafenan23_sound') !== 'off';
    } catch {
      return true;
    }
  });
  const knownOrderCodesRef = useRef(new Set());
  const hasInitialOrdersRef = useRef(false);
  const [printPayload, setPrintPayload] = useState(null);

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
  const [menuCategoryFilter, setMenuCategoryFilter] = useState('Semua');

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
    apiFetch('/api/admin/auth/me')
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
        const incoming = Array.isArray(data.orders) ? data.orders : [];

        if (!hasInitialOrdersRef.current) {
          knownOrderCodesRef.current = new Set(incoming.map((o) => o.order_code));
          hasInitialOrdersRef.current = true;
        } else {
          let hasNewPending = false;
          for (const o of incoming) {
            if (!knownOrderCodesRef.current.has(o.order_code)) {
              knownOrderCodesRef.current.add(o.order_code);
              if (o.order_status === 'PENDING') {
                hasNewPending = true;
              }
            }
          }
          if (hasNewPending && soundEnabled) {
            playNewOrderChime();
          }
        }

        setOrders(incoming);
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
    [tableFilter, soundEnabled]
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

  useEffect(() => {
    if (!printPayload) return undefined;
    const handleAfterPrint = () => setPrintPayload(null);
    window.addEventListener('afterprint', handleAfterPrint);
    const frame = requestAnimationFrame(() => {
      window.print();
    });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, [printPayload]);

  function toggleSound() {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('cafenan23_sound', next ? 'on' : 'off');
      } catch {
        // ignore storage restriction
      }
      if (next) playNewOrderChime();
      return next;
    });
  }

  function handlePrintReceipt(order) {
    setPrintPayload({ type: 'receipt', order });
  }

  function handlePrintAllQr(qrItems) {
    setPrintPayload({ type: 'qr', qrItems });
  }

  async function handleLogin(e) {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError('');
    try {
      const data = await apiFetch('/api/admin/auth/login', {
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
    await apiFetch('/api/admin/auth/logout', { method: 'POST' }).catch(() => {});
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
      const result = await apiFetch(`/api/orders/${encodeURIComponent(editingOrder.order_code)}/items`, {
        method: 'PUT',
        body: JSON.stringify({
          items: draftOrderItems.map((it) => ({
            menu_id: Number(it.menu_id),
            quantity: Number(it.quantity),
            custom_note: it.custom_note?.trim() || null,
          })),
        }),
      });
      const diff = Number(result.price_difference || 0);
      let banner = `Isi pesanan ${editingOrder.order_code} berhasil diperbarui.`;
      if (editingOrder.payment_status === 'PAID') {
        if (diff > 0) {
          banner = `Pesanan ${editingOrder.order_code} diperbarui. Tambahan bayar ${formatRupiah(diff)} diselesaikan di kasir (tunai / QRIS kasir).`;
        } else if (diff < 0) {
          banner = `Pesanan ${editingOrder.order_code} diperbarui. Kembalikan selisih ${formatRupiah(Math.abs(diff))} ke pelanggan di kasir.`;
        }
      }
      setEditingOrder(null);
      setActionBanner(banner);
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

  const cashierOrders = useMemo(
    () =>
      sortedFilteredOrders.filter(
        (o) => o.payment_status === 'UNPAID' && o.order_status === 'PENDING'
      ),
    [sortedFilteredOrders]
  );

  const kitchenOrders = useMemo(
    () =>
      sortedFilteredOrders.filter(
        (o) =>
          o.payment_status === 'PAID' &&
          (o.order_status === 'PENDING' || o.order_status === 'PREPARING')
      ),
    [sortedFilteredOrders]
  );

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

  const menuCategories = useMemo(
    () => ['Semua', ...new Set(menus.map((m) => m.category))],
    [menus]
  );

  const filteredMenus = useMemo(() => {
    if (menuCategoryFilter === 'Semua') return menus;
    return menus.filter((m) => m.category === menuCategoryFilter);
  }, [menus, menuCategoryFilter]);

  function renderOrderActions(order) {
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
              className="min-h-11 px-4 rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-sm cursor-pointer"
            >
              Terima Tunai
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => openEditOrderModal(order)}
              className="min-h-11 px-3.5 rounded-xl border border-[#6F2F14] text-[#6F2F14] font-bold text-xs cursor-pointer"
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
            className="min-h-11 px-3.5 rounded-xl border border-[#6F2F14] font-bold text-xs cursor-pointer"
          >
            Sync Bayar
          </button>
        )}

        {order.payment_status === 'PAID' && order.order_status === 'PENDING' && (
          <>
            <button
              type="button"
              disabled={isBusy}
              onClick={() =>
                runOrderAction(
                  order.order_code,
                  () =>
                    apiFetch(`/api/orders/${encodeURIComponent(order.order_code)}/status`, {
                      method: 'PATCH',
                      body: JSON.stringify({ order_status: 'PREPARING' }),
                    }),
                  `Pesanan ${order.order_code} mulai diproses dapur.`
                )
              }
              className="min-h-11 px-4 rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-sm cursor-pointer"
            >
              Mulai Masak
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => openEditOrderModal(order)}
              className="min-h-11 px-3.5 rounded-xl border border-[#6F2F14] text-[#6F2F14] font-bold text-xs cursor-pointer"
            >
              Ubah Pesanan
            </button>
          </>
        )}

        {order.order_status === 'PREPARING' && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() =>
              runOrderAction(
                order.order_code,
                () =>
                  apiFetch(`/api/orders/${encodeURIComponent(order.order_code)}/status`, {
                    method: 'PATCH',
                    body: JSON.stringify({ order_status: 'COMPLETED' }),
                  }),
                `Pesanan ${order.order_code} selesai disajikan.`
              )
            }
            className="min-h-11 px-4 rounded-full bg-[#6F2F14] text-[#FDEFD3] font-bold text-sm cursor-pointer"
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
                      apiFetch(`/api/orders/${encodeURIComponent(order.order_code)}/status`, {
                        method: 'PATCH',
                        body: JSON.stringify({ order_status: 'CANCELLED' }),
                      }),
                    `Pesanan ${order.order_code} dibatalkan.`
                  )
                }
                className="min-h-11 px-3 rounded-xl bg-[#991B1B] text-white font-bold text-xs cursor-pointer"
              >
                Ya, Batalkan
              </button>
              <button
                type="button"
                onClick={() => setConfirmCancelCode('')}
                className="min-h-11 px-3 rounded-xl border border-[#D8BFA0] text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setConfirmCancelCode(order.order_code)}
              className="min-h-11 px-3 rounded-xl border border-[#FCA5A5] text-[#991B1B] font-semibold text-xs cursor-pointer"
            >
              Batalkan
            </button>
          ))}

        {order.order_status !== 'CANCELLED' && (
          <button
            type="button"
            onClick={() => handlePrintReceipt(order)}
            className="min-h-11 px-3 rounded-xl border border-[#D8BFA0] bg-[#FFF8EB] text-[#6F2F14] font-semibold text-xs cursor-pointer"
          >
            Cetak Struk
          </button>
        )}
      </div>
    );
  }

  function renderOrderTicket(order) {
    const isCashUnpaid =
      order.payment_method === 'CASH' &&
      order.payment_status === 'UNPAID' &&
      order.order_status === 'PENDING';

    return (
      <article
        key={order.order_code}
        className={`bg-white rounded-2xl p-4 space-y-3 ${
          isCashUnpaid ? 'border-2 border-[#6F2F14]' : 'border border-[#EAD6B8]'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 rounded-xl bg-[#6F2F14] text-[#FDEFD3] font-extrabold text-sm">
              Meja {order.table_number}
            </span>
            <div>
              <p className="font-bold text-sm leading-tight">{order.order_code}</p>
              <p className="text-xs text-[#7A4B35]">{formatTime(order.created_at)}</p>
            </div>
          </div>

          <span
            className={`px-2.5 py-1 rounded-md text-xs font-bold shrink-0 ${
              order.payment_status === 'PAID'
                ? 'bg-[#DCFCE7] text-[#14532D]'
                : order.payment_status === 'FAILED'
                  ? 'bg-[#FEE2E2] text-[#991B1B]'
                  : 'bg-[#FEF3C7] text-[#78350F]'
            }`}
          >
            {order.payment_method === 'CASH' ? 'TUNAI' : 'ONLINE'} • {order.payment_status}
          </span>
        </div>

        <ul className="space-y-1.5 border-y border-[#EAD6B8] py-2.5">
          {order.items.map((it) => (
            <li key={it.id} className="text-sm">
              <div className="flex justify-between gap-2">
                <span className="font-semibold">
                  {it.quantity}x {it.menu_name_snapshot}
                </span>
                <span className="text-[#7A4B35] shrink-0">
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

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <p className="text-xs text-[#7A4B35]">Dapur: {order.order_status}</p>
            <p className="text-base font-extrabold">{formatRupiah(order.total_amount)}</p>
          </div>
          {renderOrderActions(order)}
        </div>
      </article>
    );
  }

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#FDEFD3] text-[#6F2F14] flex items-center justify-center p-6">
        <p className="font-semibold">Memeriksa sesi staf Cafenan 23...</p>
      </div>
    );
  }

  if (!staffUser) {
    return (
      <div className="min-h-screen bg-[#FDEFD3] text-[#6F2F14] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-3xl border border-[#EAD6B8] p-8 space-y-6">
          <div className="flex items-center gap-3.5">
            <img
              src="/images/logo.webp"
              alt="Logo Cafenan 23"
              className="w-14 h-14 rounded-2xl object-cover border border-[#EAD6B8]"
            />
            <div>
              <h1 className="text-2xl font-extrabold leading-tight">Staf Cafenan 23</h1>
              <p className="text-sm text-[#7A4B35]">Panel desktop kasir, dapur, dan katalog menu</p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="staff-username" className="block text-sm font-semibold mb-1.5">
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
                className="w-full min-h-11.5 rounded-xl border border-[#D8BFA0] px-3.5 text-sm"
              />
            </div>

            <div>
              <label htmlFor="staff-password" className="block text-sm font-semibold mb-1.5">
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
                className="w-full min-h-11.5 rounded-xl border border-[#D8BFA0] px-3.5 text-sm"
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
              className="w-full min-h-12 rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-sm cursor-pointer"
            >
              {loginBusy ? 'Memverifikasi...' : 'Masuk Layar Staf'}
            </button>
          </form>

          <a
            href="/"
            className="block text-center min-h-11 leading-11 text-sm font-medium text-[#7A4B35] underline underline-offset-4"
          >
            Kembali ke Menu Pelanggan
          </a>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="no-print min-h-screen bg-[#FDEFD3] text-[#6F2F14] flex flex-col lg:flex-row">
      {/* Desktop Left Navigation Rail (purposeful: keeps cashier/kitchen board full-height) */}
      <aside className="lg:w-64 lg:min-h-screen bg-white border-b lg:border-b-0 lg:border-r border-[#EAD6B8] p-4 lg:p-5 flex flex-col justify-between gap-4 shrink-0">
        <div className="space-y-5">
          <div className="flex items-center gap-3">
            <img
              src="/images/logo.webp"
              alt="Logo Cafenan 23"
              className="w-11 h-11 rounded-xl object-cover border border-[#EAD6B8] shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-xl font-extrabold leading-tight truncate">Cafenan 23</h1>
              <p className="text-xs text-[#7A4B35] truncate">Meja Kasir & Dapur</p>
            </div>
          </div>

          <nav aria-label="Menu Staf" className="flex lg:flex-col gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('orders')}
              className={`min-h-11 px-4 rounded-xl text-left text-sm font-bold flex items-center justify-between gap-2 cursor-pointer ${
                activeTab === 'orders'
                  ? 'bg-[#6F2F14] text-[#FDEFD3]'
                  : 'bg-[#FDEFD3] text-[#6F2F14] hover:bg-[#F5E0B8]'
              }`}
            >
              <span>Antrean Pesanan</span>
              {unpaidCashCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#FFC93C] text-[#6F2F14] text-xs font-extrabold">
                  {unpaidCashCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('menus')}
              className={`min-h-11 px-4 rounded-xl text-left text-sm font-bold flex items-center justify-between gap-2 cursor-pointer ${
                activeTab === 'menus'
                  ? 'bg-[#6F2F14] text-[#FDEFD3]'
                  : 'bg-[#FDEFD3] text-[#6F2F14] hover:bg-[#F5E0B8]'
              }`}
            >
              <span>Kelola Menu</span>
              <span className="text-xs opacity-85">{menus.length}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('summary')}
              className={`min-h-11 px-4 rounded-xl text-left text-sm font-bold flex items-center justify-between gap-2 cursor-pointer ${
                activeTab === 'summary'
                  ? 'bg-[#6F2F14] text-[#FDEFD3]'
                  : 'bg-[#FDEFD3] text-[#6F2F14] hover:bg-[#F5E0B8]'
              }`}
            >
              <span>Rekap Harian</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('qr')}
              className={`min-h-11 px-4 rounded-xl text-left text-sm font-bold flex items-center justify-between gap-2 cursor-pointer ${
                activeTab === 'qr'
                  ? 'bg-[#6F2F14] text-[#FDEFD3]'
                  : 'bg-[#FDEFD3] text-[#6F2F14] hover:bg-[#F5E0B8]'
              }`}
            >
              <span>QR Meja</span>
            </button>
          </nav>
        </div>

        <div className="pt-3 border-t border-[#EAD6B8] flex lg:flex-col items-center lg:items-stretch justify-between gap-2">
          <p className="text-xs font-medium text-[#7A4B35]">
            Staf aktif: <strong className="text-[#6F2F14]">{staffUser}</strong>
          </p>
          <div className="flex lg:flex-col gap-2">
            <a
              href="/"
              className="min-h-11 px-3.5 rounded-xl border border-[#EAD6B8] inline-flex items-center justify-center text-xs sm:text-sm font-semibold"
            >
              Lihat Menu Publik
            </a>
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-11 px-4 rounded-xl bg-[#FDEFD3] border border-[#D8BFA0] text-xs sm:text-sm font-bold cursor-pointer"
            >
              Keluar
            </button>
          </div>
        </div>
      </aside>

      {/* Desktop Main Workspace */}
      <main className="flex-1 min-w-0 p-4 lg:p-6 space-y-5">
        {activeTab === 'orders' ? (
          <>
            <div className="bg-white rounded-2xl border border-[#EAD6B8] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-2xl font-extrabold leading-tight">Antrean Pesanan</h2>
                <p className="text-xs text-[#7A4B35]">
                  Pembaruan otomatis setiap 10 detik. Pesanan tunai belum dibayar diprioritaskan di kiri.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <label htmlFor="filter-table" className="text-sm font-semibold">
                  Meja:
                </label>
                <select
                  id="filter-table"
                  value={tableFilter}
                  onChange={(e) => setTableFilter(e.target.value)}
                  className="min-h-11 rounded-xl border border-[#D8BFA0] px-3 text-sm font-semibold bg-white"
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
                      className={`min-h-9.5 px-3 rounded-lg text-xs sm:text-sm font-bold cursor-pointer ${
                        queueView === tab.id ? 'bg-white text-[#6F2F14]' : 'text-[#7A4B35]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={toggleSound}
                  aria-pressed={soundEnabled}
                  className={`min-h-11 px-3.5 rounded-xl border text-xs sm:text-sm font-bold cursor-pointer ${
                    soundEnabled
                      ? 'bg-[#FDEFD3] border-[#6F2F14] text-[#6F2F14]'
                      : 'bg-white border-[#D8BFA0] text-[#7A4B35]'
                  }`}
                >
                  {soundEnabled ? 'Suara: Aktif' : 'Suara: Bisu'}
                </button>

                <button
                  type="button"
                  onClick={() => loadOrders(false)}
                  className="min-h-11 px-4 rounded-xl border border-[#D8BFA0] text-sm font-semibold cursor-pointer"
                >
                  Segarkan Sekarang
                </button>
              </div>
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
              <div className="bg-white rounded-2xl border border-[#EAD6B8] p-8 text-center">
                <p className="font-semibold">Memuat antrean pesanan masuk...</p>
              </div>
            ) : ordersError ? (
              <div className="bg-white rounded-2xl border border-[#EAD6B8] p-8 text-center space-y-3">
                <p className="font-semibold text-[#991B1B]">{ordersError}</p>
                <button
                  type="button"
                  onClick={() => loadOrders(false)}
                  className="min-h-11 px-5 rounded-full bg-[#FFC93C] text-[#6F2F14] font-bold text-sm cursor-pointer"
                >
                  Coba Muat Ulang
                </button>
              </div>
            ) : queueView === 'actionable' ? (
              /* Desktop 2-Column Split Board: Cashier Counter (Left) vs Kitchen Queue (Right) */
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                <section className="xl:col-span-5 space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-lg font-extrabold">
                      Menunggu Pembayaran ({cashierOrders.length})
                    </h3>
                    <span className="text-xs font-medium text-[#7A4B35]">
                      Kasir: terima tunai / sync online
                    </span>
                  </div>

                  {cashierOrders.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-[#EAD6B8] p-6 text-center">
                      <p className="font-bold text-sm">Tidak ada pesanan menunggu pembayaran.</p>
                      <p className="text-xs text-[#7A4B35] mt-1">
                        Pesanan tunai maupun online yang baru masuk akan tampil otomatis di sini.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {cashierOrders.map((order) => renderOrderTicket(order))}
                    </div>
                  )}
                </section>

                <section className="xl:col-span-7 space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-lg font-extrabold">
                      Antrean Dapur & Barista ({kitchenOrders.length})
                    </h3>
                    <span className="text-xs font-medium text-[#7A4B35]">
                      Pesanan lunas siap dimasak / disajikan
                    </span>
                  </div>

                  {kitchenOrders.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-[#EAD6B8] p-6 text-center">
                      <p className="font-bold text-sm">Antrean dapur sedang kosong.</p>
                      <p className="text-xs text-[#7A4B35] mt-1">
                        Setelah pembayaran diterima di kolom kiri, pesanan akan berpindah ke sini.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 2xl:grid-cols-2 gap-3">
                      {kitchenOrders.map((order) => renderOrderTicket(order))}
                    </div>
                  )}
                </section>
              </div>
            ) : sortedFilteredOrders.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#EAD6B8] p-8 text-center space-y-2">
                <p className="font-bold text-lg">Tidak ada pesanan pada filter ini.</p>
                <p className="text-sm text-[#7A4B35]">
                  Ubah filter meja atau kembali ke tampilan &ldquo;Aktif&rdquo; untuk memantau antrean berjalan.
                </p>
              </div>
            ) : (
              /* Desktop Table for All / Completed / Cancelled Orders */
              <div className="bg-white rounded-2xl border border-[#EAD6B8] overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[#EAD6B8] bg-[#FFF8EB] text-xs font-bold text-[#7A4B35]">
                      <th className="py-3 px-4">Meja & Kode</th>
                      <th className="py-3 px-4">Rincian Pesanan</th>
                      <th className="py-3 px-4">Pembayaran</th>
                      <th className="py-3 px-4">Status Dapur</th>
                      <th className="py-3 px-4">Total</th>
                      <th className="py-3 px-4">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAD6B8]">
                    {sortedFilteredOrders.map((order) => (
                      <tr key={order.order_code} className="align-top">
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="inline-block px-2.5 py-0.5 rounded-lg bg-[#6F2F14] text-[#FDEFD3] font-bold text-xs mb-1">
                            Meja {order.table_number}
                          </span>
                          <p className="font-bold text-xs">{order.order_code}</p>
                          <p className="text-xs text-[#7A4B35]">{formatTime(order.created_at)}</p>
                        </td>
                        <td className="py-3.5 px-4">
                          <ul className="space-y-1">
                            {order.items.map((it) => (
                              <li key={it.id} className="text-xs sm:text-sm">
                                <span className="font-semibold">
                                  {it.quantity}x {it.menu_name_snapshot}
                                </span>
                                {it.custom_note && (
                                  <span className="ml-2 px-1.5 py-0.5 rounded bg-[#FDEFD3] text-xs font-medium">
                                    {it.custom_note}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-md text-xs font-bold ${
                              order.payment_status === 'PAID'
                                ? 'bg-[#DCFCE7] text-[#14532D]'
                                : order.payment_status === 'FAILED'
                                  ? 'bg-[#FEE2E2] text-[#991B1B]'
                                  : 'bg-[#FEF3C7] text-[#78350F]'
                            }`}
                          >
                            {order.payment_method === 'CASH' ? 'TUNAI' : 'ONLINE'} • {order.payment_status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-md text-xs font-bold ${
                              order.order_status === 'COMPLETED'
                                ? 'bg-[#DCFCE7] text-[#14532D]'
                                : order.order_status === 'CANCELLED'
                                  ? 'bg-[#FEE2E2] text-[#991B1B]'
                                  : 'bg-[#F3E8D2] text-[#6F2F14]'
                            }`}
                          >
                            {order.order_status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap font-extrabold">
                          {formatRupiah(order.total_amount)}
                        </td>
                        <td className="py-3.5 px-4">{renderOrderActions(order)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : activeTab === 'summary' ? (
          <DailySummaryTab onUnauthorized={() => setStaffUser(null)} />
        ) : activeTab === 'qr' ? (
          <QrTablesTab onPrintAllQr={handlePrintAllQr} />
        ) : (
          /* Tab 2: Desktop Menu Management Table */
          <section className="space-y-4">
            <div className="bg-white rounded-2xl border border-[#EAD6B8] px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-2xl font-extrabold leading-tight">Katalog Menu Cafenan 23</h2>
                <p className="text-xs sm:text-sm text-[#7A4B35]">
                  Kelola daftar menu, harga, ketersediaan, serta unggah foto (otomatis dikonversi ke WebP).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <label htmlFor="menu-cat-filter" className="sr-only">
                  Filter kategori menu
                </label>
                <select
                  id="menu-cat-filter"
                  value={menuCategoryFilter}
                  onChange={(e) => setMenuCategoryFilter(e.target.value)}
                  className="min-h-11 rounded-xl border border-[#D8BFA0] px-3 text-sm font-semibold bg-white"
                >
                  {menuCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat === 'Semua' ? 'Semua Kategori' : cat}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={openCreateMenuModal}
                  className="min-h-11.5 px-5 rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-sm cursor-pointer"
                >
                  Tambah Menu Baru
                </button>
              </div>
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
              <div className="bg-white rounded-2xl border border-[#EAD6B8] p-8 text-center">
                <p className="font-semibold">Memuat daftar menu...</p>
              </div>
            ) : filteredMenus.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#EAD6B8] p-8 text-center space-y-3">
                <p className="font-bold text-lg">Tidak ada menu pada kategori ini.</p>
                <button
                  type="button"
                  onClick={openCreateMenuModal}
                  className="min-h-11 px-5 rounded-full bg-[#FFC93C] text-[#6F2F14] font-bold text-sm cursor-pointer"
                >
                  Tambah Menu Baru
                </button>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-[#EAD6B8] overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[#EAD6B8] bg-[#FFF8EB] text-xs font-bold text-[#7A4B35]">
                      <th className="py-3 px-4">Foto</th>
                      <th className="py-3 px-4">Menu & Deskripsi</th>
                      <th className="py-3 px-4">Kategori</th>
                      <th className="py-3 px-4">Harga</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Tindakan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EAD6B8]">
                    {filteredMenus.map((menu) => (
                      <tr key={menu.id} className="align-middle">
                        <td className="py-3 px-4 w-20">
                          {menu.image_url ? (
                            <img
                              src={menu.image_url}
                              alt={menu.name}
                              className="w-16 h-16 rounded-xl object-cover border border-[#EAD6B8] bg-[#FDEFD3]"
                            />
                          ) : (
                            <div className="w-16 h-16 rounded-xl border border-[#EAD6B8] bg-[#FDEFD3] flex items-center justify-center text-xs text-[#7A4B35] text-center px-1">
                              Tanpa Foto
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-bold text-base">{menu.name}</p>
                          {menu.description && (
                            <p className="text-xs text-[#7A4B35] mt-0.5 max-w-md">
                              {menu.description}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-medium text-[#7A4B35]">
                          {menu.category}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-extrabold">
                          {formatRupiah(menu.price)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`px-2.5 py-1 rounded-md text-xs font-bold ${
                              menu.is_available
                                ? 'bg-[#DCFCE7] text-[#14532D]'
                                : 'bg-[#FEE2E2] text-[#991B1B]'
                            }`}
                          >
                            {menu.is_available ? 'Tersedia' : 'Habis'}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => toggleMenuAvailability(menu)}
                              className="min-h-11 px-3 rounded-xl bg-[#FDEFD3] border border-[#D8BFA0] text-xs font-bold cursor-pointer"
                            >
                              {menu.is_available ? 'Tandai Habis' : 'Aktifkan'}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditMenuModal(menu)}
                              className="min-h-11 px-3 rounded-xl border border-[#6F2F14] text-xs font-bold cursor-pointer"
                            >
                              Ubah / Foto
                            </button>
                            {confirmDeleteId === menu.id ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMenu(menu.id)}
                                  className="min-h-11 px-3 rounded-xl bg-[#991B1B] text-white text-xs font-bold cursor-pointer"
                                >
                                  Ya, Hapus
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="min-h-11 px-2.5 rounded-xl border border-[#D8BFA0] text-xs font-semibold cursor-pointer"
                                >
                                  Batal
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(menu.id)}
                                className="min-h-11 px-3 rounded-xl border border-[#FCA5A5] text-[#991B1B] text-xs font-semibold cursor-pointer"
                              >
                                Hapus
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>

      {/* Desktop Modal: Edit Unpaid Cash Order Items */}
      {editingOrder && (
        <div
          className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-4"
          onClick={() => !savingOrderItems && setEditingOrder(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-order-title"
            className="bg-white w-full max-w-xl rounded-2xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="edit-order-title" className="text-xl font-extrabold">
                  Ubah Pesanan Meja {editingOrder.table_number}
                </h2>
                <p className="text-xs text-[#7A4B35]">
                  {editingOrder.order_code} ({editingOrder.payment_method === 'CASH' ? 'Tunai' : 'Online'} • {editingOrder.payment_status})
                </p>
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
                        <span className="min-w-6 text-center font-bold text-sm">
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
                      className="w-full min-h-11 rounded-xl border border-[#D8BFA0] px-3 text-xs"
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
                    className="flex-1 min-h-11 rounded-xl border border-[#D8BFA0] bg-white px-3 text-sm"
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
                    className="min-h-11 px-4 rounded-xl bg-[#6F2F14] text-[#FDEFD3] font-bold text-xs cursor-pointer"
                  >
                    Tambahkan
                  </button>
                </div>
              </div>

              {(() => {
                const newTotal = draftOrderItems.reduce((sum, it) => sum + it.price * it.quantity, 0);
                const diff = newTotal - Number(editingOrder.total_amount);
                return (
                  <div className="rounded-xl bg-[#FDEFD3] border border-[#EAD6B8] p-3.5 space-y-1.5 text-sm">
                    {editingOrder.payment_status === 'PAID' && (
                      <div className="flex items-center justify-between text-[#7A4B35]">
                        <span>Sudah dibayar sebelumnya</span>
                        <span className="font-semibold">{formatRupiah(editingOrder.total_amount)}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between font-extrabold text-base">
                      <span>Perkiraan Total Baru</span>
                      <span>{formatRupiah(newTotal)}</span>
                    </div>
                    {editingOrder.payment_status === 'PAID' && (
                      <div className="pt-1.5 border-t border-[#D8BFA0] flex items-center justify-between font-bold">
                        <span>
                          {diff > 0
                            ? 'Kurang bayar (Tunai / QRIS kasir)'
                            : diff < 0
                              ? 'Kembalikan selisih ke pelanggan'
                              : 'Selisih pembayaran'}
                        </span>
                        <span className={diff > 0 ? 'text-[#991B1B]' : 'text-[#14532D]'}>
                          {diff > 0
                            ? `+${formatRupiah(diff)}`
                            : diff < 0
                              ? formatRupiah(Math.abs(diff))
                              : 'Rp 0'}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}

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
                className="w-full min-h-12 rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-sm cursor-pointer"
              >
                {savingOrderItems ? 'Menyimpan...' : 'Simpan Perubahan Pesanan'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Desktop 2-Column Modal: Create / Edit Menu + WebP Photo Upload */}
      {menuModalOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-4"
          onClick={() => !savingMenu && setMenuModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="menu-modal-title"
            className="bg-white w-full max-w-2xl rounded-2xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5"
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

            <form onSubmit={handleSaveMenu} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-3.5">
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
                      className="w-full min-h-11 rounded-xl border border-[#D8BFA0] px-3 text-sm"
                    />
                  </div>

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
                      className="w-full min-h-11 rounded-xl border border-[#D8BFA0] px-3 text-sm"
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
                      className="w-full min-h-11 rounded-xl border border-[#D8BFA0] px-3 text-sm"
                    />
                  </div>

                  <div>
                    <label htmlFor="menu-desc" className="block text-sm font-semibold mb-1">
                      Deskripsi Singkat (opsional)
                    </label>
                    <textarea
                      id="menu-desc"
                      rows={3}
                      maxLength={255}
                      value={menuForm.description}
                      onChange={(e) => setMenuForm((f) => ({ ...f, description: e.target.value }))}
                      placeholder="Contoh: Espresso dengan susu dingin dan gula aren"
                      className="w-full rounded-xl border border-[#D8BFA0] p-3 text-sm"
                    />
                  </div>

                  <label className="flex items-center gap-2.5 min-h-11 cursor-pointer">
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
                </div>

                <div className="rounded-2xl bg-[#FDEFD3] border border-[#EAD6B8] p-4 space-y-3 flex flex-col justify-between">
                  <div className="space-y-3">
                    <label htmlFor="menu-photo-file" className="block text-sm font-bold">
                      Upload Foto Menu (otomatis WebP)
                    </label>
                    <input
                      id="menu-photo-file"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleFileChange}
                      className="block w-full text-xs text-[#6F2F14] file:mr-3 file:min-h-10 file:px-4 file:rounded-full file:border-0 file:bg-[#6F2F14] file:text-[#FDEFD3] file:font-semibold file:cursor-pointer"
                    />
                    <p className="text-xs text-[#7A4B35]">
                      JPG, PNG, atau WebP maksimal 2 MB. Dikecilkan ke maks 800 px format WebP.
                    </p>

                    {filePreview || menuForm.image_url ? (
                      <img
                        src={filePreview || menuForm.image_url}
                        alt="Pratinjau foto menu"
                        className="w-full h-44 rounded-2xl object-cover border border-[#D8BFA0] bg-white"
                      />
                    ) : (
                      <div className="w-full h-44 rounded-2xl border border-dashed border-[#D8BFA0] bg-white flex items-center justify-center text-xs text-[#7A4B35]">
                        Belum ada foto dipilih
                      </div>
                    )}
                  </div>

                  <div>
                    <label htmlFor="menu-image-url" className="block text-xs font-semibold mb-1">
                      Atau tempel URL Gambar manual (opsional)
                    </label>
                    <input
                      id="menu-image-url"
                      type="text"
                      maxLength={255}
                      value={menuForm.image_url}
                      onChange={(e) => setMenuForm((f) => ({ ...f, image_url: e.target.value }))}
                      placeholder="/images/menu/kopi-susu.webp"
                      className="w-full min-h-11 rounded-xl border border-[#D8BFA0] bg-white px-3 text-xs"
                    />
                  </div>
                </div>
              </div>

              {menuFormError && (
                <p
                  role="alert"
                  className="rounded-xl bg-[#FEE2E2] border border-[#FCA5A5] p-3 text-xs font-semibold text-[#991B1B]"
                >
                  {menuFormError}
                </p>
              )}

              <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EAD6B8]">
                <button
                  type="button"
                  onClick={() => setMenuModalOpen(false)}
                  disabled={savingMenu}
                  className="min-h-11 px-5 rounded-full border border-[#D8BFA0] text-sm font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingMenu}
                  className="min-h-11 px-6 rounded-full bg-[#FFC93C] hover:bg-[#F5BD26] text-[#6F2F14] font-bold text-sm cursor-pointer"
                >
                  {savingMenu ? 'Menyimpan...' : 'Simpan Menu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>

      {/* Print-Only Area: Thermal 58mm/80mm Receipt or A4 QR Table Sheet */}
      {printPayload && (
        <div className="print-only">
          {printPayload.type === 'receipt' && (
            <div className="thermal-receipt">
              <div style={{ textAlign: 'center', marginBottom: '6px' }}>
                <div style={{ fontWeight: 'bold', fontSize: '14px' }}>CAFENAN 23</div>
                <div>Struk Pesanan / Tiket Dapur</div>
              </div>
              <div style={{ borderTop: '1px dashed #000', paddingTop: '4px', marginBottom: '6px' }}>
                <div>Meja   : Meja {printPayload.order.table_number}</div>
                <div>Kode   : {printPayload.order.order_code}</div>
                <div>Waktu  : {formatTime(printPayload.order.created_at)}</div>
                <div>
                  Bayar  : {printPayload.order.payment_method} ({printPayload.order.payment_status})
                </div>
              </div>
              <div style={{ borderTop: '1px dashed #000', borderBottom: '1px dashed #000', padding: '6px 0' }}>
                {printPayload.order.items.map((it) => (
                  <div key={it.id} style={{ marginBottom: '4px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                      <span>
                        {it.quantity}x {it.menu_name_snapshot}
                      </span>
                      <span>{formatRupiah(it.price_at_order * it.quantity)}</span>
                    </div>
                    {it.custom_note && (
                      <div style={{ fontWeight: 'bold', paddingLeft: '8px' }}>
                        Catatan: {it.custom_note}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontWeight: 'bold',
                  fontSize: '13px',
                  marginTop: '6px',
                }}
              >
                <span>TOTAL</span>
                <span>{formatRupiah(printPayload.order.total_amount)}</span>
              </div>
              <div style={{ textAlign: 'center', marginTop: '10px', fontSize: '10px' }}>
                Terima kasih telah memesan di Cafenan 23
              </div>
            </div>
          )}

          {printPayload.type === 'qr' && (
            <div className="qr-print-grid">
              {printPayload.qrItems.map((item) => (
                <div key={item.table} className="qr-print-card">
                  <div style={{ fontWeight: 'bold', fontSize: '14px', marginBottom: '2px' }}>
                    CAFENAN 23
                  </div>
                  <div style={{ fontWeight: 'bold', fontSize: '18px', marginBottom: '6px' }}>
                    MEJA {item.table}
                  </div>
                  <img
                    src={item.dataUrl}
                    alt={`QR Meja ${item.table}`}
                    style={{ width: '42mm', height: '42mm', margin: '0 auto', display: 'block' }}
                  />
                  <div style={{ fontSize: '10px', marginTop: '6px' }}>
                    Scan QR untuk pesan dari meja
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}
