import React, { useState } from 'react';
import {
  Smartphone,
  Tablet,
  Monitor,
  Bell,
  Send,
  Trash2,
  Eye,
  EyeOff,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import { apiFetch } from '../utils/api';

const BADGE_OPTIONS = ['Offer', 'New Stock', 'Sale', 'Notice', 'Update'];

export default function AppAlertsTab({
  pwaSummary,
  appNotifications = [],
  onUpdated,
  showToast,
}) {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [badge, setBadge] = useState('Offer');
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState('');
  const [busyId, setBusyId] = useState('');

  const summary = pwaSummary || {
    totalInstalls: 0,
    mobileInstalls: 0,
    tabletInstalls: 0,
    desktopInstalls: 0,
    pushSubscribers: 0,
    recentInstalls: [],
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      showToast('Please enter both a notification title and message.');
      return;
    }
    setSending(true);
    setSendFeedback('');
    try {
      const res = await apiFetch('/api/admin/app-notifications', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          message: message.trim(),
          badge,
          url: '/',
        }),
      });
      setTitle('');
      setMessage('');
      setSendFeedback(
        `Notification published for all installed app users! Instant push sent to ${res.pushSentCount || 0} subscribed device(s).`
      );
      showToast('Notification sent to installed users!');
      onUpdated();
    } catch (err) {
      showToast(err.message || 'Failed to send notification.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleActive = async (notif) => {
    setBusyId(notif.id);
    try {
      await apiFetch(`/api/admin/app-notifications/${notif.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: notif.active === false }),
      });
      showToast(notif.active === false ? 'Notification activated.' : 'Notification hidden.');
      onUpdated();
    } catch (err) {
      showToast(err.message || 'Could not update notification.');
    } finally {
      setBusyId('');
    }
  };

  const handleDelete = async (id) => {
    setBusyId(id);
    try {
      await apiFetch(`/api/admin/app-notifications/${id}`, { method: 'DELETE' });
      showToast('Notification deleted.');
      onUpdated();
    } catch (err) {
      showToast(err.message || 'Could not delete notification.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#1E3A5F]">
          App Installs &amp; Message Notifications
        </h1>
        <p className="text-sm text-[#6B7280]">
          Track how many customers installed your PWA app and broadcast offers or updates directly to installed users.
        </p>
      </div>

      {/* Install KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <div className="rounded-2xl border border-[#EAE2D6] bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6B7280]">
            <span>Total App Installs</span>
            <Smartphone className="h-4 w-4 text-[#D96B27]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#1E3A5F]">{summary.totalInstalls}</div>
          <div className="mt-1 text-[11px] text-[#8A8175]">Unique installed devices</div>
        </div>

        <div className="rounded-2xl border border-[#EAE2D6] bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6B7280]">
            <span>Mobile &amp; Tablet</span>
            <Tablet className="h-4 w-4 text-[#1E3A5F]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#1E3A5F]">
            {(summary.mobileInstalls || 0) + (summary.tabletInstalls || 0)}
          </div>
          <div className="mt-1 text-[11px] text-[#8A8175]">
            {summary.mobileInstalls || 0} Mobile • {summary.tabletInstalls || 0} Tablet
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAE2D6] bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6B7280]">
            <span>Desktop Installs</span>
            <Monitor className="h-4 w-4 text-slate-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#1E3A5F]">{summary.desktopInstalls || 0}</div>
          <div className="mt-1 text-[11px] text-[#8A8175]">Laptop / PC browser apps</div>
        </div>

        <div className="rounded-2xl border border-[#EAE2D6] bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6B7280]">
            <span>Push Subscribers</span>
            <Bell className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-700">{summary.pushSubscribers || 0}</div>
          <div className="mt-1 text-[11px] text-[#8A8175]">Instant background push alerts</div>
        </div>
      </div>

      {/* Broadcast Notification Composer */}
      <form
        onSubmit={handleSend}
        className="rounded-2xl border border-[#EAE2D6] bg-white p-5 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Bell className="h-5 w-5 text-[#D96B27]" />
          <h2 className="font-display text-lg font-bold text-[#1E3A5F]">
            Send Message Notification to Installed Users
          </h2>
        </div>
        <p className="text-xs text-[#6B7280]">
          Every installed user sees this message as an in-app notification banner when they open the app. Users who enabled Push Alerts also receive an instant OS notification on their phone even when the app is closed.
        </p>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[#374151]">
              Notification Title *
            </label>
            <input
              type="text"
              required
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Back-to-School Offer: Flat 15% Off Notebooks!"
              className="w-full rounded-xl border border-[#E2D9CB] bg-[#FAF7F2] px-3.5 py-2.5 text-sm focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#374151]">Badge Label</label>
            <select
              value={badge}
              onChange={(e) => setBadge(e.target.value)}
              className="w-full rounded-xl border border-[#E2D9CB] bg-[#FAF7F2] px-3.5 py-2.5 text-sm focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
            >
              {BADGE_OPTIONS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-[#374151]">Message *</label>
          <textarea
            rows={3}
            required
            maxLength={500}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Write your announcement, festive sale message, or new stock arrival update..."
            className="w-full rounded-xl border border-[#E2D9CB] bg-[#FAF7F2] px-3.5 py-2.5 text-sm focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
          />
        </div>

        {sendFeedback && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{sendFeedback}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={sending}
            className="inline-flex items-center gap-2 rounded-full bg-[#D96B27] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#C15B1D] disabled:opacity-60 cursor-pointer"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {sending ? 'Sending...' : 'Send Notification'}
          </button>
        </div>
      </form>

      {/* Sent Notifications History */}
      <div className="rounded-2xl border border-[#EAE2D6] bg-white p-5 space-y-3">
        <h2 className="font-display text-lg font-bold text-[#1E3A5F]">
          Sent Notifications ({appNotifications.length})
        </h2>
        {appNotifications.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#8A8175]">
            No notifications sent yet. Send your first store announcement above!
          </p>
        ) : (
          <div className="divide-y divide-[#EFE8DC]">
            {appNotifications.map((n) => (
              <div
                key={n.id}
                className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[#1E3A5F] px-2.5 py-0.5 text-[10px] font-bold uppercase text-white">
                      {n.badge || 'Update'}
                    </span>
                    <span className="text-sm font-bold text-[#1E3A5F]">{n.title}</span>
                    {n.active === false && (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        Hidden
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#4B5563]">{n.message}</p>
                  <div className="mt-1.5 text-[11px] text-[#8A8175]">
                    Sent {n.createdAt ? new Date(n.createdAt).toLocaleString('en-IN') : ''} • Push delivered:{' '}
                    <strong className="text-[#1E3A5F]">{n.pushSentCount || 0}</strong>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === n.id}
                    onClick={() => handleToggleActive(n)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E2D9CB] px-2.5 py-1.5 text-xs font-semibold text-[#1E3A5F] hover:bg-[#FAF7F2] disabled:opacity-50 cursor-pointer"
                  >
                    {n.active === false ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                    {n.active === false ? 'Show' : 'Hide'}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === n.id}
                    onClick={() => handleDelete(n.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Installs Log */}
      <div className="rounded-2xl border border-[#EAE2D6] bg-white p-5">
        <h2 className="font-display text-lg font-bold text-[#1E3A5F]">Recent App Installs</h2>
        {summary.recentInstalls.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#8A8175]">
            No app installs recorded yet. Installs will appear here automatically when customers add your store to their home screen.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#EFE8DC] text-[#6B7280]">
                  <th className="py-2 pr-4 font-semibold">Device</th>
                  <th className="py-2 pr-4 font-semibold">Platform</th>
                  <th className="py-2 pr-4 font-semibold">Installed On</th>
                  <th className="py-2 font-semibold">Last Opened</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F5EFE6]">
                {summary.recentInstalls.map((item, idx) => (
                  <tr key={`${item.deviceId}-${idx}`}>
                    <td className="py-2.5 pr-4 font-semibold capitalize text-[#1E3A5F]">
                      {item.deviceType}
                    </td>
                    <td className="py-2.5 pr-4 text-[#4B5563]">{item.platform}</td>
                    <td className="py-2.5 pr-4 text-[#6B7280]">
                      {item.installedAt ? new Date(item.installedAt).toLocaleString('en-IN') : '—'}
                    </td>
                    <td className="py-2.5 text-[#6B7280]">
                      {item.lastSeenAt ? new Date(item.lastSeenAt).toLocaleString('en-IN') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
