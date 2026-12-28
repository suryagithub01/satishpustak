import React from 'react';
import { X, ShieldCheck, FileText, RotateCcw } from 'lucide-react';

const TABS = [
  { id: 'privacy', label: 'Privacy Policy', icon: ShieldCheck },
  { id: 'terms', label: 'Terms of Service', icon: FileText },
  { id: 'refund', label: 'Refund & Cancellation', icon: RotateCcw },
];

export default function LegalPolicyModal({ activePolicy, onSelectPolicy, onClose, settings }) {
  if (!activePolicy) return null;

  const shopName = (settings?.shopName || 'Satish Pustak Bhandar').trim();
  const address = settings?.address || 'Ekta chowk, Dalmianagar, Dehri On Sone, Bihar';
  const phone = settings?.phone || '';
  const email = settings?.email || '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Store Policies"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#EAE2D6] bg-[#FAF7F2] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#EAE2D6] bg-white px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#1E3A5F]">{shopName} — Store Policies</h2>
            <p className="text-xs text-[#6B7280]">Customer privacy, terms of use, and return/refund guidelines</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#6B7280] transition hover:bg-[#FAF7F2] hover:text-[#1E3A5F]"
            aria-label="Close policies"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Policy Tabs */}
        <div className="flex gap-1.5 overflow-x-auto border-b border-[#EAE2D6] bg-white px-5 py-2.5">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activePolicy === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => onSelectPolicy(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-[#1E3A5F] text-white'
                    : 'bg-[#FAF7F2] text-[#4B5563] hover:bg-[#EFE8DC] hover:text-[#1E3A5F]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5 text-sm leading-relaxed text-[#374151]">
          {activePolicy === 'privacy' && (
            <>
              <h3 className="font-display text-base font-bold text-[#1E3A5F]">Privacy Policy</h3>
              <p>
                At <strong>{shopName}</strong>, we respect your privacy and collect only the information needed
                to process your orders, prepare school booklist quotes, and provide customer support.
              </p>
              <div className="space-y-2">
                <h4 className="font-semibold text-[#1E3A5F]">1. Information We Collect</h4>
                <ul className="list-disc space-y-1 pl-5">
                  <li>Account &amp; checkout details: Name, email address (verified via OTP), mobile number, and delivery address.</li>
                  <li>Booklist quote uploads: Photos of school booklists you voluntarily upload to receive a price estimate.</li>
                  <li>Order &amp; payment status: Order items, totals, and payment verification IDs from Razorpay or UPI.</li>
                </ul>
              </div>
              <div className="space-y-2">
                <h4 className="font-semibold text-[#1E3A5F]">2. Payment Security</h4>
                <p>
                  Online payments are processed securely through <strong>Razorpay</strong> (PCI-DSS compliant).
                  We never store your debit/credit card numbers, CVV, net-banking passwords, or UPI PINs on our servers.
                </p>
              </div>
              <div className="space-y-2">
                <h4 className="font-semibold text-[#1E3A5F]">3. How We Use &amp; Protect Your Data</h4>
                <p>
                  Your details are used strictly for order fulfillment, delivery coordination, invoices, and
                  booklist quotes. We do not sell or rent customer data to third parties. To request deletion of
                  your account or uploaded booklist photo, contact us using the details below.
                </p>
              </div>
            </>
          )}

          {activePolicy === 'terms' && (
            <>
              <h3 className="font-display text-base font-bold text-[#1E3A5F]">Terms of Service</h3>
              <p>
                By browsing or placing an order on <strong>{shopName}</strong>, you agree to the following terms:
              </p>
              <div className="space-y-2">
                <h4 className="font-semibold text-[#1E3A5F]">1. Accounts &amp; Authentic Orders</h4>
                <p>
                  Checkout requires a verified customer account (email OTP verification) to protect against
                  fraudulent or duplicate orders. You agree to provide accurate contact and delivery information.
                </p>
              </div>
              <div className="space-y-2">
                <h4 className="font-semibold text-[#1E3A5F]">2. Pricing, Stock &amp; Delivery</h4>
                <p>
                  All prices are listed in Indian Rupees (INR). Final order totals and applicable area-wise
                  delivery charges are calculated on our server at checkout. If an item goes out of stock after
                  ordering, we will notify you promptly for a substitute or full refund.
                </p>
              </div>
              <div className="space-y-2">
                <h4 className="font-semibold text-[#1E3A5F]">3. Store Pickup &amp; Payments</h4>
                <p>
                  Available payment modes (Razorpay Online, WhatsApp UPI, Pay on Store, or Cash on Delivery when
                  enabled) are displayed at checkout. Store pickup orders should be collected within 3 days of
                  ready notification.
                </p>
              </div>
            </>
          )}

          {activePolicy === 'refund' && (
            <>
              <h3 className="font-display text-base font-bold text-[#1E3A5F]">Refund &amp; Cancellation Policy</h3>
              <div className="space-y-2">
                <h4 className="font-semibold text-[#1E3A5F]">1. Order Cancellation</h4>
                <p>
                  Orders can be cancelled before they are packed or dispatched by contacting us via phone or
                  WhatsApp with your Order Number. Once dispatched, cancellations may not be possible.
                </p>
              </div>
              <div className="space-y-2">
                <h4 className="font-semibold text-[#1E3A5F]">2. Returns &amp; Replacements</h4>
                <p>
                  If you receive a damaged, defective, or wrong item (e.g., wrong edition, torn pages, or
                  damaged stationery), please notify us within <strong>48 hours of delivery</strong> with a photo
                  of the item and invoice. We will arrange a free replacement or refund.
                </p>
                <p className="text-xs text-[#6B7280]">
                  Note: Used notebooks, opened pen packs, or personalized/custom gift items are not eligible for
                  return unless received damaged.
                </p>
              </div>
              <div className="space-y-2">
                <h4 className="font-semibold text-[#1E3A5F]">3. Refund Timeline</h4>
                <p>
                  Approved refunds for online payments (Razorpay / UPI) are initiated within <strong>2 business days</strong>{' '}
                  and typically reflect in your original payment account within <strong>5–7 business days</strong>{' '}
                  depending on your bank.
                </p>
              </div>
            </>
          )}

          {/* Contact Box */}
          <div className="rounded-xl border border-[#EAE2D6] bg-white p-4 text-xs text-[#4B5563]">
            <div className="font-semibold text-[#1E3A5F]">Contact {shopName}</div>
            <div className="mt-1">{address}</div>
            {(phone || email) && (
              <div className="mt-1">
                {phone ? `Phone: ${phone}` : ''}
                {phone && email ? ' • ' : ''}
                {email ? `Email: ${email}` : ''}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end border-t border-[#EAE2D6] bg-white px-5 py-3">
          <button
            onClick={onClose}
            className="rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#152B47]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
