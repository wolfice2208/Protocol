import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import AlertsPage from "./pages/AlertsPage";
import AnalyticsPage from "./pages/AnalyticsPage";
import CatalogPage from "./pages/CatalogPage";
import DealsPage from "./pages/DealsPage";
import ItemPage from "./pages/ItemPage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<DealsPage />} />
        <Route path="/items" element={<CatalogPage />} />
        <Route path="/items/:itemId" element={<ItemPage />} />
        <Route path="/alerts" element={<AlertsPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
