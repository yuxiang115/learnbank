import { HashRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AppProvider } from "./context";
import BankPage from "./pages/BankPage";
import Home from "./pages/Home";
import Report from "./pages/Report";
import Review from "./pages/Review";
import Runner from "./pages/Runner";

export default function App() {
  return (
    <AppProvider>
      <HashRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Home />} />
            <Route path="/bank/*" element={<BankPage />} />
            <Route path="/run/*" element={<Runner />} />
            <Route path="/review" element={<Review />} />
            <Route path="/report" element={<Report />} />
            <Route path="*" element={<Home />} />
          </Route>
        </Routes>
      </HashRouter>
    </AppProvider>
  );
}
