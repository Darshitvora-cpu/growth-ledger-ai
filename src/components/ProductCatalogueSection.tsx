'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Package, Plus, Search, Tag, Pencil, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { formatINR, formatQty } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';
import BarcodeScannerModal from '@/components/BarcodeScannerModal';
import RfidManagementSection from '@/components/RfidManagementSection';
import { GST_RATES, PRODUCT_UNITS } from '@/lib/validation';

interface ProductDto {
  id: string;
  shopId: string;
  categoryName: string;
  name: string;
  sku: string;
  barcode: string | null;
  unit: string;
  purchasePricePaise: string | null;
  sellingPricePaise: string;
  gstRatePercent: number;
  hsnCode: string | null;
  taxInclusive: boolean;
  openingStockMilli: string;
  currentStockMilli: string;
  minStockMilli: string;
  nearestExpiryDate?: string | null;
  alertStatus: 'OUT_OF_STOCK' | 'LOW_STOCK' | 'IN_STOCK';
}

interface ProductSummaryDto {
  totalProducts: number;
  outOfStockCount: number;
  lowStockCount: number;
  estimatedStockValuePaise: string | null;
}

interface ProductCatalogueSectionProps {
  shopId: string;
  role: string;
  onAuditRefresh?: () => void;
}

export default function ProductCatalogueSection({
  shopId,
  role,
  onAuditRefresh,
}: ProductCatalogueSectionProps) {
  const canRead = hasPermission(role, 'PRODUCT_READ');
  const canManage = hasPermission(role, 'PRODUCT_MANAGE');
  const canSeeCost = hasPermission(role, 'PRODUCT_COST_READ');

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [categories, setCategories] = useState<string[]>([]);
  const [products, setProducts] = useState<ProductDto[]>([]);
  const [summary, setSummary] = useState<ProductSummaryDto>({
    totalProducts: 0,
    outOfStockCount: 0,
    lowStockCount: 0,
    estimatedStockValuePaise: null,
  });

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'IN_STOCK'>('ALL');

  // Inline category form
  const [showCatForm, setShowCatForm] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  // Add / Edit product form
  const [showForm, setShowForm] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductDto | null>(null);
  const [pName, setPName] = useState('');
  const [pCategory, setPCategory] = useState('Grocery & Staples');
  const [pSku, setPSku] = useState('');
  const [pBarcode, setPBarcode] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [invView, setInvView] = useState<'catalogue' | 'rfid'>('catalogue');
  const [pUnit, setPUnit] = useState<string>('pcs');
  const [pPurchasePrice, setPPurchasePrice] = useState('');
  const [pSellingPrice, setPSellingPrice] = useState('');
  const [pGstRate, setPGstRate] = useState<number>(5);
  const [pHsn, setPHsn] = useState('');
  const [pTaxInclusive, setPTaxInclusive] = useState(true);
  const [pOpeningStock, setPOpeningStock] = useState('0');
  const [pMinStock, setPMinStock] = useState('5');
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [pSupplierId, setPSupplierId] = useState('');

  useEffect(() => {
    fetch('/api/parties?type=SUPPLIER', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.parties) setSuppliers(d.parties);
      })
      .catch(() => {});
  }, [shopId]);

  const loadCategories = useCallback(async () => {
    if (!canRead) return;
    const res = await fetch('/api/product-categories', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      setCategories(data.categories ?? []);
    }
  }, [canRead]);

  const loadProducts = useCallback(async () => {
    if (!canRead) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      if (categoryFilter !== 'ALL') params.set('category', categoryFilter);
      if (statusFilter !== 'ALL') params.set('status', statusFilter);

      const res = await fetch(`/api/products?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not load products.');
      } else {
        setProducts(data.products ?? []);
        setSummary(
          data.summary ?? {
            totalProducts: 0,
            outOfStockCount: 0,
            lowStockCount: 0,
            estimatedStockValuePaise: null,
          }
        );
      }
    } finally {
      setLoading(false);
    }
  }, [canRead, search, categoryFilter, statusFilter]);

  useEffect(() => {
    loadCategories();
  }, [shopId, loadCategories]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadProducts();
    }, 150);
    return () => clearTimeout(timer);
  }, [shopId, loadProducts]);

  function openAddForm() {
    setError('');
    setNotice('');
    setEditingProduct(null);
    setPName('');
    setPCategory(categories[0] || 'General');
    setPSku('');
    setPBarcode('');
    setPUnit('pcs');
    setPPurchasePrice('');
    setPSellingPrice('');
    setPGstRate(5);
    setPHsn('');
    setPTaxInclusive(true);
    setPOpeningStock('0');
    setPMinStock('5');
    setShowForm(true);
  }

  function openEditForm(p: ProductDto) {
    setError('');
    setNotice('');
    setEditingProduct(p);
    setPName(p.name);
    setPCategory(p.categoryName);
    setPSku(p.sku);
    setPBarcode(p.barcode || '');
    setPUnit(p.unit);
    setPPurchasePrice(
      p.purchasePricePaise !== null ? (Number(p.purchasePricePaise) / 100).toFixed(2) : ''
    );
    setPSellingPrice((Number(p.sellingPricePaise) / 100).toFixed(2));
    setPGstRate(p.gstRatePercent);
    setPHsn(p.hsnCode || '');
    setPTaxInclusive(p.taxInclusive);
    setPOpeningStock(formatQty(BigInt(p.openingStockMilli)));
    setPMinStock(formatQty(BigInt(p.minStockMilli)));
    setShowForm(true);
  }

  async function handleSaveCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await fetch('/api/product-categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newCategoryName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not add category.');
        return;
      }
      const createdName: string = data.category.name;
      setNewCategoryName('');
      setShowCatForm(false);
      await loadCategories();
      setPCategory(createdName);
      setNotice(`Category "${createdName}" added.`);
      onAuditRefresh?.();
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (editingProduct) {
        const payload: Record<string, unknown> = {
          name: pName,
          categoryName: pCategory,
          barcode: pBarcode,
          unit: pUnit,
          sellingPrice: pSellingPrice,
          gstRatePercent: pGstRate,
          hsnCode: pHsn,
          taxInclusive: pTaxInclusive,
          minStock: pMinStock || '0',
        };
        if (canSeeCost && pPurchasePrice !== '') {
          payload.purchasePrice = pPurchasePrice;
        }
        const res = await fetch(`/api/products/${editingProduct.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Could not update product.');
          return;
        }
        setShowForm(false);
        setEditingProduct(null);
        setNotice(`Updated "${data.product.name}".`);
      } else {
        const res = await fetch('/api/products', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: pName,
            categoryName: pCategory,
            sku: pSku,
            barcode: pBarcode,
            unit: pUnit,
            purchasePrice: pPurchasePrice || '0',
            sellingPrice: pSellingPrice,
            gstRatePercent: pGstRate,
            hsnCode: pHsn,
            taxInclusive: pTaxInclusive,
            openingStock: pOpeningStock || '0',
            minStock: pMinStock || '0',
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || 'Could not save product.');
          return;
        }
        setShowForm(false);
        setNotice(`Added "${data.product.name}" (${data.product.sku}).`);
      }
      await Promise.all([loadProducts(), loadCategories()]);
      onAuditRefresh?.();
    } finally {
      setBusy(false);
    }
  }

  if (!canRead) return null;

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Package className="w-4 h-4 text-blue-600" />
          <h2 className="text-sm font-bold">Product Catalogue &amp; Stock Alerts</h2>
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setError('');
                setShowCatForm((v) => !v);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1 hover:bg-slate-50 dark:bg-slate-800"
            >
              <Tag className="w-3.5 h-3.5" />
              <span>Add Category</span>
            </button>
            <button
              type="button"
              onClick={() => (showForm && !editingProduct ? setShowForm(false) : openAddForm())}
              className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-blue-700"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Product</span>
            </button>
          </div>
        )}
      </div>

      <div className="flex gap-2 mb-3">
        <button
          type="button"
          onClick={() => setInvView('catalogue')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
            invView === 'catalogue'
              ? 'bg-blue-600 text-white border-blue-600'
              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
          }`}
        >
          Product Catalogue
        </button>
        <button
          type="button"
          onClick={() => setInvView('rfid')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
            invView === 'rfid'
              ? 'bg-blue-600 text-white border-blue-600'
              : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700'
          }`}
        >
          RFID Management
        </button>
      </div>

      {invView === 'rfid' ? (
        <RfidManagementSection shopId={shopId} products={products} canManage={canManage} />
      ) : (
        <>
          {/* Clickable KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
        <button
          type="button"
          onClick={() => setStatusFilter('ALL')}
          className={`text-left p-2.5 rounded-lg border transition ${
            statusFilter === 'ALL'
              ? 'border-blue-500 bg-blue-50'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100'
          }`}
        >
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Total Products</p>
          <p className="text-base font-bold text-slate-900 dark:text-slate-100">{summary.totalProducts}</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'LOW_STOCK' ? 'ALL' : 'LOW_STOCK')}
          className={`text-left p-2.5 rounded-lg border transition ${
            statusFilter === 'LOW_STOCK'
              ? 'border-amber-500 bg-amber-50'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100'
          }`}
        >
          <p className="text-[11px] text-amber-700 font-medium">Low Stock Alerts</p>
          <p className="text-base font-bold text-amber-800">{summary.lowStockCount}</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'OUT_OF_STOCK' ? 'ALL' : 'OUT_OF_STOCK')}
          className={`text-left p-2.5 rounded-lg border transition ${
            statusFilter === 'OUT_OF_STOCK'
              ? 'border-red-500 bg-red-50'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100'
          }`}
        >
          <p className="text-[11px] text-red-700 font-medium">Out of Stock</p>
          <p className="text-base font-bold text-red-800">{summary.outOfStockCount}</p>
        </button>

        <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Stock Value (Cost)</p>
          <p className="text-base font-bold text-slate-900 dark:text-slate-100">
            {summary.estimatedStockValuePaise !== null
              ? formatINR(BigInt(summary.estimatedStockValuePaise))
              : 'Hidden'}
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-3 p-2.5 rounded-lg bg-green-50 border border-green-200 text-xs text-green-800">
          {notice}
        </div>
      )}

      {/* Inline Add Category Form */}
      {showCatForm && canManage && (
        <form
          onSubmit={handleSaveCategory}
          className="mb-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            placeholder="New category name (e.g. Pooja Items)"
            required
            className="flex-1 min-w-[200px] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-sm bg-white dark:bg-slate-900"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold disabled:opacity-60"
          >
            Save Category
          </button>
          <button
            type="button"
            onClick={() => setShowCatForm(false)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
          >
            Cancel
          </button>
        </form>
      )}

      {/* Add / Edit Product Form */}
      {showForm && canManage && (
        <form
          onSubmit={handleSaveProduct}
          className="mb-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-800">
              {editingProduct ? `Edit Product (${editingProduct.sku})` : 'New Product'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingProduct(null);
              }}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <label className="block sm:col-span-2">
              <span className="font-medium text-slate-700 dark:text-slate-200">Product Name *</span>
              <input
                type="text"
                required
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="e.g. Maggi 2-Minute Noodles 70g"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Category *</span>
              <select
                value={pCategory}
                onChange={(e) => setPCategory(e.target.value)}
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">SKU (auto if blank)</span>
              <input
                type="text"
                value={pSku}
                disabled={Boolean(editingProduct)}
                onChange={(e) => setPSku(e.target.value)}
                placeholder="SKU-0001"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900 disabled:bg-slate-100"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Barcode (EAN/UPC)</span>
              <div className="mt-1 flex gap-1.5">
                <input
                  type="text"
                  value={pBarcode}
                  onChange={(e) => setPBarcode(e.target.value)}
                  placeholder="8901058000123"
                  className="flex-1 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="px-3 py-2 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 text-xs font-semibold"
                >
                  Scan
                </button>
              </div>
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Unit *</span>
              <select
                value={pUnit}
                onChange={(e) => setPUnit(e.target.value)}
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              >
                {PRODUCT_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>

            {canSeeCost && (
              <label className="block">
                <span className="font-medium text-slate-700 dark:text-slate-200">Purchase Price (₹)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={pPurchasePrice}
                  onChange={(e) => setPPurchasePrice(e.target.value)}
                  placeholder="10.00"
                  className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
                />
              </label>
            )}

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Selling Price (₹) *</span>
              <input
                type="text"
                inputMode="decimal"
                required
                value={pSellingPrice}
                onChange={(e) => setPSellingPrice(e.target.value)}
                placeholder="14.00"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">GST Rate (%) *</span>
              <select
                value={pGstRate}
                onChange={(e) => setPGstRate(Number(e.target.value))}
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              >
                {GST_RATES.map((g) => (
                  <option key={g} value={g}>
                    {g}% GST
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">HSN Code (4–8 digits)</span>
              <input
                type="text"
                value={pHsn}
                onChange={(e) => setPHsn(e.target.value)}
                placeholder="1902"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              />
            </label>

            {!editingProduct && (
              <label className="block">
                <span className="font-medium text-slate-700 dark:text-slate-200">Opening Stock</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={pOpeningStock}
                  onChange={(e) => setPOpeningStock(e.target.value)}
                  placeholder="0"
                  className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
                />
              </label>
            )}

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Min Stock Alert Level</span>
              <input
                type="text"
                inputMode="decimal"
                value={pMinStock}
                onChange={(e) => setPMinStock(e.target.value)}
                placeholder="5"
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700 dark:text-slate-200">Supplier (Purchased From)</span>
              <select
                value={pSupplierId}
                onChange={(e) => setPSupplierId(e.target.value)}
                className="mt-1 w-full border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-900"
              >
                <option value="">Optional: Select Supplier...</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={pTaxInclusive}
                onChange={(e) => setPTaxInclusive(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>Selling price includes GST (MRP / Tax Inclusive)</span>
            </label>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditingProduct(null);
                }}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-60"
              >
                {busy ? 'Saving...' : editingProduct ? 'Save Changes' : 'Save Product'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col sm:flex-row gap-2 mb-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product name, SKU, barcode, or HSN..."
            className="w-full border border-slate-300 dark:border-slate-700 rounded-lg pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-900"
          />
        </div>
        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs bg-white dark:bg-slate-900"
        >
          <option value="ALL">All Categories</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by stock status"
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(e.target.value as 'ALL' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'IN_STOCK')
          }
          className="border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs bg-white dark:bg-slate-900"
        >
          <option value="ALL">All Stock Status</option>
          <option value="IN_STOCK">In Stock</option>
          <option value="LOW_STOCK">Low Stock</option>
          <option value="OUT_OF_STOCK">Out of Stock</option>
        </select>
      </div>

      {/* Product List */}
      {loading ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">Loading product catalogue...</p>
      ) : products.length === 0 ? (
        <div className="p-6 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
          {summary.totalProducts === 0 && !search && categoryFilter === 'ALL'
            ? 'No products added yet. Click "Add Product" to start your shop catalogue.'
            : 'No products match the current search or filter.'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3 font-semibold">Product</th>
                <th className="py-2 pr-3 font-semibold">Category</th>
                <th className="py-2 pr-3 font-semibold">GST / HSN</th>
                {canSeeCost && <th className="py-2 pr-3 font-semibold text-right">Purchase</th>}
                <th className="py-2 pr-3 font-semibold text-right">Selling</th>
                <th className="py-2 pr-3 font-semibold text-right">Stock</th>
                {canSeeCost && <th className="py-2 pr-3 font-semibold text-right">Stock Value (₹)</th>}
                <th className="py-2 pr-3 font-semibold">Expiry</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                {canManage && <th className="py-2 font-semibold text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {products.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50 dark:bg-slate-800">
                  <td className="py-2.5 pr-3">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{p.name}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {p.sku}
                      {p.barcode ? ` • Barcode: ${p.barcode}` : ''}
                    </p>
                  </td>
                  <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-200">{p.categoryName}</td>
                  <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-200">
                    {p.gstRatePercent}% {p.taxInclusive ? 'Incl.' : '+GST'}
                    {p.hsnCode ? (
                      <span className="block text-[11px] text-slate-400">HSN {p.hsnCode}</span>
                    ) : null}
                  </td>
                  {canSeeCost && (
                    <td className="py-2.5 pr-3 text-right text-slate-700 dark:text-slate-200">
                      {p.purchasePricePaise !== null
                        ? formatINR(BigInt(p.purchasePricePaise))
                        : '—'}
                    </td>
                  )}
                  <td className="py-2.5 pr-3 text-right font-semibold text-slate-900 dark:text-slate-100">
                    {formatINR(BigInt(p.sellingPricePaise))}
                  </td>
                  <td className="py-2.5 pr-3 text-right">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {formatQty(BigInt(p.currentStockMilli), p.unit)}
                    </span>
                    <span className="block text-[11px] text-slate-400">
                      Min: {formatQty(BigInt(p.minStockMilli))}
                    </span>
                    {p.alertStatus === 'OUT_OF_STOCK' && (
                      <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-semibold">
                        Order Now
                      </span>
                    )}
                    {p.alertStatus === 'LOW_STOCK' && (
                      <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                        Need to Order
                      </span>
                    )}
                  </td>
                  {canSeeCost && (
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">
                      {p.purchasePricePaise !== null
                        ? formatINR((BigInt(p.currentStockMilli) * BigInt(p.purchasePricePaise)) / 1000n)
                        : '—'}
                    </td>
                  )}
                  <td className="py-2.5 pr-3 text-[11px] font-mono text-slate-600 dark:text-slate-300">
                    {p.nearestExpiryDate ? p.nearestExpiryDate.slice(0, 10) : '—'}
                  </td>
                  <td className="py-2.5 pr-3">
                    {p.alertStatus === 'OUT_OF_STOCK' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-[11px] font-semibold">
                        <AlertTriangle className="w-3 h-3" />
                        Out of Stock
                      </span>
                    ) : p.alertStatus === 'LOW_STOCK' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-semibold">
                        <AlertTriangle className="w-3 h-3" />
                        Low Stock
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-100 text-green-800 text-[11px] font-semibold">
                        <CheckCircle2 className="w-3 h-3" />
                        In Stock
                      </span>
                    )}
                  </td>
                  {canManage && (
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => openEditForm(p)}
                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-slate-100"
                      >
                        <Pencil className="w-3 h-3" />
                        Edit
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <BarcodeScannerModal
        open={scannerOpen}
        title="Scan Product Barcode"
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => {
          setPBarcode(code);
          void fetch(`/api/products/barcode/${encodeURIComponent(code)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (d?.product && d.product.id !== editingProduct?.id) {
                setError(`Duplicate barcode: already assigned to ${d.product.name}.`);
              }
            });
        }}
      />
        </>
      )}
    </section>
  );
}
