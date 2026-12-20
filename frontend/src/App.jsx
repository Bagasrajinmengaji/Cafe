import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import CustomerOrderPage from './pages/CustomerOrderPage.jsx';
import OrderTrackingPage from './pages/OrderTrackingPage.jsx';
import StaffDashboardPage from './pages/StaffDashboardPage.jsx';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<CustomerOrderPage />} />
        <Route path="/order/:orderCode" element={<OrderTrackingPage />} />
        <Route path="/admin" element={<StaffDashboardPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
