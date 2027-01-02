import React, { useEffect, useState } from 'react';
import { X, ShoppingBag, MessageCircle, Check, Minus, Plus, PackageCheck, Star, Zap } from 'lucide-react';
import { apiFetch, formatINR, buildWhatsAppProductUrl } from '../utils/api';

export default function ProductModal({
  product,
  categoryName,
  settings,
  user,
  onOpenAuth,
  onClose,
  onAddToCart,
  onBuyNow,
  onProductUpdated,
}) {
  const [qty, setQty] = useState(1);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [reviewForm, setReviewForm] = useState({ rating: 5, comment: '' });
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewMsg, setReviewMsg] = useState({ text: '', isError: false });

  useEffect(() => {
    setActivePhotoIdx(0);
    setQty(1);
    setReviewMsg({ text: '', isError: false });
  }, [product?.id]);

  if (!product) return null;

  const gallery = (() => {
    const list = (Array.isArray(product.images) ? product.images : []).filter((im) => im?.url);
    if (list.length > 0) {
      return list.map((im, idx) => ({
        label: im.label || (idx === 0 ? 'Front Photo' : idx === 1 ? 'Back Photo' : `Photo ${idx + 1}`),
        url: im.url,
        alt: im.alt || `${product.name}${idx === 1 ? ' - Back view' : ''}`,
      }));
    }
    return [
      {
        label: 'Front Photo',
        url: product.image,
        alt: product.imageAlt || product.name,
      },
    ];
  })();
  const activePhoto = gallery[activePhotoIdx] || gallery[0];

  const reviews = Array.isArray(product.reviews) ? product.reviews : [];
  const avgRating =
    reviews.length > 0
      ? (reviews.reduce((s, r) => s + (Number(r.rating) || 5), 0) / reviews.length).toFixed(1)
      : null;

  const handleSubmitReview = async (e) => {
    e.preventDefault();
    setReviewMsg({ text: '', isError: false });
    setSubmittingReview(true);
    try {
      const res = await apiFetch(`/api/products/${product.id}/reviews`, {
        method: 'POST',
        body: JSON.stringify(reviewForm),
      });
      setReviewForm({ rating: 5, comment: '' });
      setReviewMsg({ text: 'Thank you! Your verified review has been published.', isError: false });
      if (res?.product) onProductUpdated?.(res.product);
    } catch (err) {
      setReviewMsg({ text: err.message || 'Could not submit review.', isError: true });
    } finally {
      setSubmittingReview(false);
    }
  };

  const discount =
    product.mrp > product.price
      ? Math.round(((product.mrp - product.price) / product.mrp) * 100)
      : 0;

  const waUrl = buildWhatsAppProductUrl(settings.whatsappNumber, product, settings.shopName);

  const handleAdd = () => {
    onAddToCart(product, qty);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="relative grid max-h-[90vh] w-full max-w-3xl grid-cols-1 overflow-y-auto rounded-2xl bg-white shadow-2xl md:grid-cols-2"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute right-3.5 top-3.5 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#1F242D] shadow-sm transition hover:bg-[#FAF7F2]"
          aria-label="Close"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Image Gallery */}
        <div className="relative bg-[#FAF7F2] p-6 flex flex-col items-center justify-center gap-3">
          <div className="relative w-full">
            <img
              src={activePhoto.url}
              alt={activePhoto.alt}
              className="aspect-square w-full rounded-xl bg-white p-2 object-contain shadow-xs"
            />
            {product.badge && (
              <span className="absolute left-3 top-3 rounded-full bg-[#D96B27] px-3 py-1 text-xs font-semibold text-white shadow-sm">
                {product.badge}
              </span>
            )}
            {gallery.length > 1 && (
              <span className="absolute bottom-3 left-3 rounded-full bg-black/60 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                {activePhoto.label}
              </span>
            )}
          </div>

          {gallery.length > 1 && (
            <div className="flex w-full items-center gap-2 overflow-x-auto pb-1">
              {gallery.map((img, idx) => (
                <button
                  type="button"
                  key={idx}
                  onClick={() => setActivePhotoIdx(idx)}
                  className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 transition ${
                    activePhotoIdx === idx
                      ? 'border-[#1E3A5F] shadow-xs'
                      : 'border-transparent opacity-70 hover:opacity-100'
                  }`}
                  title={img.label}
                >
                  <img src={img.url} alt={img.alt} className="h-full w-full bg-white p-0.5 object-contain" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Details */}
        <div className="flex flex-col justify-between p-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#D96B27]">
              <span>{categoryName}</span>
              <span className="text-[#D4C8B8]">•</span>
              <span className="text-[#6B7280] font-normal">SKU: {product.sku}</span>
            </div>

            <h2 className="mt-2 font-display text-2xl font-bold leading-snug text-[#1E3A5F]">
              {product.name}
            </h2>

            {avgRating && (
              <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-amber-600">
                <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
                <span>{avgRating}</span>
                <span className="text-[#6B7280] font-normal">
                  ({reviews.length} {reviews.length === 1 ? 'review' : 'reviews'})
                </span>
              </div>
            )}

            <div className="mt-3 flex items-baseline gap-2.5">
              <span className="text-2xl font-bold text-[#1F242D]">{formatINR(product.price)}</span>
              {product.mrp > product.price && (
                <>
                  <span className="text-sm text-[#9A9185] line-through">
                    {formatINR(product.mrp)}
                  </span>
                  <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                    Save {discount}%
                  </span>
                </>
              )}
            </div>

            <div className="mt-2 flex items-center gap-1.5 text-xs font-medium">
              <PackageCheck className="h-4 w-4 text-emerald-600" />
              {product.stock > 0 ? (
                <span className="text-emerald-700">
                  In Stock ({product.stock} units ready to dispatch)
                </span>
              ) : (
                <span className="text-rose-600">Currently Out of Stock</span>
              )}
            </div>

            <p className="mt-4 text-sm leading-relaxed text-[#4B5563]">{product.description}</p>

            {product.highlights?.length > 0 && (
              <ul className="mt-4 space-y-1.5">
                {product.highlights.map((h, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-[#374151]">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D96B27]" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            )}

            {/* Customer Reviews & Star Rating */}
            <div className="mt-5 border-t border-[#EFE8DC] pt-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#1E3A5F]">
                Customer Reviews ({reviews.length})
              </div>
              {reviews.length > 0 && (
                <div className="mt-2 max-h-32 space-y-2 overflow-y-auto pr-1">
                  {reviews.slice(0, 5).map((r) => (
                    <div
                      key={r.id}
                      className="rounded-xl border border-[#EFE8DC] bg-[#FAF7F2] px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-[#1E3A5F]">{r.authorName}</span>
                          {r.verifiedPurchase && (
                            <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                              Verified Buyer
                            </span>
                          )}
                        </div>
                        <span className="font-semibold text-amber-600">{'★'.repeat(r.rating)}</span>
                      </div>
                      <p className="mt-0.5 text-[#4B5563]">{r.comment}</p>
                    </div>
                  ))}
                </div>
              )}

              {user ? (
                <form onSubmit={handleSubmitReview} className="mt-3 space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
                    <span>
                      Reviewing as <strong className="text-[#1E3A5F]">{user.name}</strong>
                    </span>
                    <select
                      value={reviewForm.rating}
                      onChange={(e) =>
                        setReviewForm({ ...reviewForm, rating: Number(e.target.value) })
                      }
                      aria-label="Rating"
                      className="rounded-xl border border-[#E2D9CB] bg-[#FAF7F2] px-2.5 py-1 text-xs font-semibold text-amber-700"
                    >
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>
                          {n} ★
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <input
                      required
                      type="text"
                      value={reviewForm.comment}
                      onChange={(e) => setReviewForm({ ...reviewForm, comment: e.target.value })}
                      placeholder="Write your verified buyer review..."
                      className="flex-1 rounded-xl border border-[#E2D9CB] px-3 py-1.5 text-xs focus:border-[#1E3A5F] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={submittingReview}
                      className="rounded-full bg-[#1E3A5F] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#162C49] disabled:opacity-50"
                    >
                      {submittingReview ? '...' : 'Post'}
                    </button>
                  </div>
                  {reviewMsg.text && (
                    <p
                      className={`text-[11px] font-semibold ${
                        reviewMsg.isError ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {reviewMsg.text}
                    </p>
                  )}
                </form>
              ) : (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#EFE8DC] bg-[#FAF7F2] px-3 py-2.5 text-xs">
                  <span className="text-[#4B5563]">
                    Only signed-in customers who purchased this item can leave feedback.
                  </span>
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="rounded-full bg-[#1E3A5F] px-3 py-1 font-semibold text-white hover:bg-[#162C49]"
                  >
                    Sign In to Review
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="mt-6 space-y-3 border-t border-[#EFE8DC] pt-4">
            <div className="flex items-center gap-3">
              <div className="flex items-center rounded-full border border-[#E2D9CB] bg-[#FAF7F2]">
                <button
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="p-2.5 text-[#1E3A5F] hover:text-[#D96B27]"
                  aria-label="Decrease quantity"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-8 text-center text-sm font-semibold">{qty}</span>
                <button
                  onClick={() => setQty((q) => Math.min(product.stock || 1, q + 1))}
                  className="p-2.5 text-[#1E3A5F] hover:text-[#D96B27]"
                  aria-label="Increase quantity"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <button
                onClick={handleAdd}
                disabled={product.stock <= 0}
                className="flex flex-1 items-center justify-center gap-2 rounded-full bg-[#1E3A5F] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#162C49] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <ShoppingBag className="h-4 w-4" />
                Add • {formatINR(product.price * qty)}
              </button>
            </div>

            {onBuyNow && (
              <button
                type="button"
                onClick={() => onBuyNow(product, qty)}
                disabled={product.stock <= 0}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-[#D96B27] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#C15B1D] disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
              >
                <Zap className="h-4 w-4" />
                Buy Now • {formatINR(product.price * qty)}
              </button>
            )}

            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-full border border-[#25D366] bg-[#25D366]/10 px-5 py-2.5 text-sm font-semibold text-[#128C7E] transition hover:bg-[#25D366]/20"
            >
              <MessageCircle className="h-4 w-4" />
              Order / Ask on WhatsApp
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
