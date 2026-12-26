(function () {
  "use strict";

  const CFG = window.C2EXIT_CONFIG || {
    productName: "C2Exit",
    priceUsd: 12,
    priceLabel: "$12 one-time",
    checkoutUrl: "",
    proCodePrefix: "C2EXIT-PRO-",
    proPreunlocked: false,
  };

  const STORAGE_KEY = "c2exit_state_v1";

  const DEFAULT_PROVIDERS = [
    {
      id: "c2-onestorage",
      name: "Synology C2 OneStorage",
      type: "baseline",
      protocol: "Hyper Backup (C2)",
      billingModel: "c2_tier",
      minGb: 300,
      annualMinFee: 29.99,
      annualPerTb: 79.99,
      monthlyPerTb: 0,
      egressNote: "No egress fee; 300 GB min tier (29.99/yr). 1 TB+ rate editable (community summaries report 77.99-79.99/yr).",
    },
    {
      id: "backblaze-b2",
      name: "Backblaze B2",
      type: "alt",
      protocol: "Hyper Backup (S3)",
      billingModel: "per_tb_mo",
      minGb: 0,
      annualMinFee: 0,
      annualPerTb: 0,
      monthlyPerTb: 6.0,
      egressNote: "Editable reference rate ($6/TB/mo). Pay only for stored GB; free egress up to 3x avg storage.",
    },
    {
      id: "cloudflare-r2",
      name: "Cloudflare R2",
      type: "alt",
      protocol: "Hyper Backup (S3)",
      billingModel: "per_tb_mo_free10",
      minGb: 0,
      annualMinFee: 0,
      annualPerTb: 0,
      monthlyPerTb: 15.0,
      egressNote: "Editable reference rate ($0.015/GB/mo, 10 GB free tier, $0 egress). Great for <200 GB.",
    },
    {
      id: "hetzner-bx11",
      name: "Hetzner Storage Box (1 TB)",
      type: "alt",
      protocol: "rsync / WebDAV / SFTP",
      billingModel: "flat_tb",
      minGb: 1000,
      annualMinFee: 46.08,
      annualPerTb: 46.08,
      monthlyPerTb: 3.84,
      egressNote: "Editable reference rate (~3.84 EUR/mo incl. VAT varies by country); unlimited traffic.",
    },
    {
      id: "wasabi-s3",
      name: "Wasabi Hot Cloud Storage",
      type: "alt",
      protocol: "Hyper Backup (S3)",
      billingModel: "per_tb_mo",
      minGb: 1000,
      annualMinFee: 0,
      annualPerTb: 0,
      monthlyPerTb: 6.99,
      egressNote: "Editable reference rate ($6.99/TB/mo, 1 TB minimum & 90-day deleted object minimum).",
    },
    {
      id: "secondary-nas",
      name: "Offsite Secondary NAS (Hyper Backup Vault)",
      type: "alt",
      protocol: "Hyper Backup Vault",
      billingModel: "flat_annual",
      minGb: 0,
      annualMinFee: 20.0,
      annualPerTb: 0,
      monthlyPerTb: 0,
      egressNote: "Editable estimate for electricity/amortization if you already own a remote Synology NAS.",
    },
  ];

  const CHECKLIST_PHASES = [
    {
      title: "Phase 1 — Verify Renewal Date & Plan Transition",
      items: [
        { id: "p1-1", text: "Check your current Synology C2 billing portal renewal date and confirm your already-paid cycle end date (already-paid cycles are unaffected by the Dec 22, 2026 transition)." },
        { id: "p1-2", text: "Confirm whether auto-renewal is currently enabled; legacy 100 GB / 300 GB auto-renew plans move to C2 OneStorage 300 GB (29.99 USD/EUR per year) on the next billing cycle." },
        { id: "p1-3", text: "Record actual used backup size (GB), version retention count, and client-side encryption status for each Hyper Backup task." },
      ],
    },
    {
      title: "Phase 2 — Build Parallel Backup Target (Do Not Delete C2 Yet)",
      items: [
        { id: "p2-1", text: "Create your new destination bucket/account (S3-compatible, WebDAV, rsync, or Hyper Backup Vault) with least-privilege credentials and MFA enabled." },
        { id: "p2-2", text: "Create a brand-new, separate Hyper Backup task pointing to the new destination. Leave the existing Synology C2 task intact and read-only during migration." },
        { id: "p2-3", text: "Run the full initial backup to the new destination and verify completion without warnings in Hyper Backup logs." },
      ],
    },
    {
      title: "Phase 3 — Integrity Check, Test Restore & Key Backup",
      items: [
        { id: "p3-1", text: "Run Hyper Backup 'Backup Integrity Check' (including data check) on the new destination task." },
        { id: "p3-2", text: "Perform a real test restore of sample files from the new destination into a temporary folder on your NAS and confirm file hashes/contents open cleanly." },
        { id: "p3-3", text: "Export and store your Hyper Backup client-side encryption key (.pem) and password in an offline password manager / physical safe." },
      ],
    },
    {
      title: "Phase 4 — Safe Billing Cutover (Zero Destructive Scripts)",
      items: [
        { id: "p4-1", text: "Keep your existing C2 snapshots online until the new backup has completed at least 2-3 scheduled incremental runs." },
        { id: "p4-2", text: "Turn off C2 auto-renewal in the Synology C2 portal before your next billing date (no destructive deletion commands needed; let the old cycle expire gracefully after verifying restores)." },
        { id: "p4-3", text: "Set a calendar reminder 7 days and 48 hours before your renewal date to double-check auto-renewal is disabled." },
      ],
    },
  ];

  function cloneDefaults() {
    return JSON.parse(JSON.stringify(DEFAULT_PROVIDERS));
  }

  let state = {
    usedGb: 95,
    legacyTier: "100gb",
    legacyAnnualCost: 9.99,
    currency: "EUR",
    renewalDate: "2027-02-15",
    autoRenew: "on",
    oneStorage1TbRate: 79.99,
    providers: cloneDefaults(),
    checks: {},
    proUnlocked: Boolean(CFG.proPreunlocked),
    proCode: "",
    fleet: [
      { id: "nas-1", name: "DS923+ Home", usedGb: 95, legacyTier: "100gb", legacyCost: 9.99, renewalDate: "2027-02-15" },
      { id: "nas-2", name: "DS224+ Studio", usedGb: 180, legacyTier: "300gb", legacyCost: 24.99, renewalDate: "2027-04-01" },
    ],
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          state = Object.assign(state, parsed);
          if (!Array.isArray(state.providers) || state.providers.length === 0) {
            state.providers = cloneDefaults();
          }
          if (CFG.proPreunlocked) state.proUnlocked = true;
        }
      }
    } catch (_) {
      // ignore storage errors in private browsing
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // ignore
    }
  }

  function sym() {
    return state.currency === "USD" ? "$" : "€";
  }

  function fmtMoney(n) {
    const val = Number.isFinite(n) ? n : 0;
    return sym() + val.toFixed(2);
  }

  function calcProviderAnnual(p, usedGb) {
    const gb = Math.max(1, Number(usedGb) || 1);
    const tb = gb / 1000;
    if (p.billingModel === "c2_tier") {
      if (gb <= 300) return Number(p.annualMinFee) || 29.99;
      const tbBlocks = Math.max(1, Math.ceil(gb / 1000));
      return tbBlocks * (Number(p.annualPerTb) || 79.99);
    }
    if (p.billingModel === "per_tb_mo") {
      const billedGb = Math.max(gb, Number(p.minGb) || 0);
      return (billedGb / 1000) * (Number(p.monthlyPerTb) || 0) * 12;
    }
    if (p.billingModel === "per_tb_mo_free10") {
      const billableGb = Math.max(0, gb - 10);
      return (billableGb / 1000) * (Number(p.monthlyPerTb) || 0) * 12;
    }
    if (p.billingModel === "flat_tb") {
      const blocks = Math.max(1, Math.ceil(gb / 1000));
      return blocks * (Number(p.monthlyPerTb) || 0) * 12;
    }
    return Number(p.annualMinFee) || 0;
  }

  function daysUntil(dateStr) {
    if (!dateStr) return null;
    const target = new Date(dateStr + "T00:00:00");
    if (Number.isNaN(target.getTime())) return null;
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((target - today) / 86400000);
  }

  function syncInputsFromState() {
    document.getElementById("usedGb").value = state.usedGb;
    document.getElementById("legacyTier").value = state.legacyTier;
    document.getElementById("legacyAnnualCost").value = state.legacyAnnualCost;
    document.getElementById("currency").value = state.currency;
    document.getElementById("renewalDate").value = state.renewalDate;
    document.getElementById("autoRenew").value = state.autoRenew;
    document.getElementById("oneStorage1TbRate").value = state.oneStorage1TbRate;
  }

  function render() {
    // Sync editable 1 TB+ C2 rate into provider row
    const c2Row = state.providers.find((p) => p.id === "c2-onestorage");
    if (c2Row) {
      c2Row.annualPerTb = Number(state.oneStorage1TbRate) || 79.99;
    }

    const usedGb = Math.max(1, Number(state.usedGb) || 1);
    const c2Annual = calcProviderAnnual(c2Row, usedGb);
    const legacyAnnual = Math.max(0, Number(state.legacyAnnualCost) || 0);
    const annualDelta = c2Annual - legacyAnnual;

    const results = state.providers.map((p) => {
      const annual = calcProviderAnnual(p, usedGb);
      return {
        provider: p,
        annual,
        tco3: annual * 3,
        tco5: annual * 5,
        perUsedGbYr: annual / usedGb,
        savings3vsC2: (c2Annual - annual) * 3,
      };
    });

    const alts = results.filter((r) => r.provider.id !== "c2-onestorage");
    let bestAlt = alts[0];
    for (const r of alts) {
      if (r.annual < bestAlt.annual) bestAlt = r;
    }

    // KPIs
    document.getElementById("kpiC2Annual").textContent = fmtMoney(c2Annual);
    document.getElementById("kpiC2Sub").textContent =
      usedGb <= 300
        ? `300 GB minimum tier (${fmtMoney(c2Annual / usedGb)}/used GB/yr)`
        : `${Math.ceil(usedGb / 1000)} TB editable tier (${fmtMoney(c2Annual / usedGb)}/used GB/yr)`;

    document.getElementById("kpiDelta").textContent =
      (annualDelta >= 0 ? "+" : "") + fmtMoney(annualDelta) + "/yr";
    document.getElementById("kpiDeltaSub").textContent =
      `vs your entered legacy cost (${fmtMoney(legacyAnnual)}/yr)`;

    document.getElementById("kpiBestAlt").textContent = bestAlt ? fmtMoney(bestAlt.annual) + "/yr" : "—";
    document.getElementById("kpiBestAltSub").textContent = bestAlt
      ? `${bestAlt.provider.name} (saves ${fmtMoney(bestAlt.savings3vsC2)} over 3 yrs)`
      : "";

    const dLeft = daysUntil(state.renewalDate);
    const kpiRenew = document.getElementById("kpiRenew");
    const kpiRenewSub = document.getElementById("kpiRenewSub");
    if (dLeft === null) {
      kpiRenew.textContent = "Set date";
      kpiRenewSub.textContent = "Enter your C2 renewal date above";
    } else if (dLeft < 0) {
      kpiRenew.textContent = `${Math.abs(dLeft)}d ago`;
      kpiRenewSub.textContent = "Renewal date passed — check C2 portal for active OneStorage cycle";
    } else {
      kpiRenew.textContent = `${dLeft} days`;
      kpiRenewSub.textContent =
        state.autoRenew === "on"
          ? "Auto-renew ON: transitions to OneStorage on next cycle"
          : "Auto-renew OFF: already-paid cycle ends safely without OneStorage charge";
    }

    // Cycle status banner
    const banner = document.getElementById("cycleBanner");
    if (state.autoRenew === "on") {
      banner.className = "banner warn";
      banner.textContent =
        `Transition status: Starting Dec 22, 2026, legacy C2 plans with auto-renewal enabled transition to C2 OneStorage on the NEXT billing cycle. Your already-paid current cycle is unaffected. With ${usedGb} GB used, your next cycle is estimated at ${fmtMoney(c2Annual)}/yr (${usedGb <= 300 ? "300 GB minimum tier" : Math.ceil(usedGb / 1000) + " TB editable tier"}).`;
    } else {
      banner.className = "banner safe";
      banner.textContent =
        "Auto-renewal is marked OFF. Your already-paid current C2 cycle continues normally until its end date. Complete your parallel backup and test restore before the cycle ends.";
    }

    // Provider table
    const tbody = document.getElementById("providerTableBody");
    tbody.innerHTML = "";
    results.forEach((r) => {
      const p = r.provider;
      const isBase = p.id === "c2-onestorage";
      const isBest = bestAlt && p.id === bestAlt.provider.id;
      const tr = document.createElement("tr");
      if (isBase) tr.className = "baseline-row";
      else if (isBest) tr.className = "best-row";

      let rateInputHtml = "";
      if (p.billingModel === "c2_tier") {
        rateInputHtml = `<input class="tbl-num" type="number" step="0.01" min="0" data-pid="${p.id}" data-field="annualMinFee" value="${p.annualMinFee}" aria-label="${p.name} 300 GB annual fee"> /yr (300GB)`;
      } else if (p.billingModel === "per_tb_mo" || p.billingModel === "per_tb_mo_free10" || p.billingModel === "flat_tb") {
        rateInputHtml = `<input class="tbl-num" type="number" step="0.01" min="0" data-pid="${p.id}" data-field="monthlyPerTb" value="${p.monthlyPerTb}" aria-label="${p.name} monthly per TB rate"> /TB/mo`;
      } else {
        rateInputHtml = `<input class="tbl-num" type="number" step="0.01" min="0" data-pid="${p.id}" data-field="annualMinFee" value="${p.annualMinFee}" aria-label="${p.name} annual fee"> /yr`;
      }

      const badges =
        (isBase ? '<span class="tag baseline">Baseline</span>' : "") +
        (isBest ? '<span class="tag best">Lowest TCO</span>' : "");

      tr.innerHTML = `
        <td>
          <strong>${escapeHtml(p.name)}</strong>${badges}
          <div style="font-size:0.78rem;color:var(--muted);margin-top:2px;">${escapeHtml(p.protocol)} — ${escapeHtml(p.egressNote)}</div>
        </td>
        <td>${rateInputHtml}</td>
        <td class="num">${fmtMoney(r.annual)}</td>
        <td class="num">${fmtMoney(r.tco3)}</td>
        <td class="num">${fmtMoney(r.tco5)}</td>
        <td class="num" style="color:${r.savings3vsC2 > 0 ? "var(--good)" : "var(--muted)"}">
          ${isBase ? "Baseline" : (r.savings3vsC2 >= 0 ? "+" : "") + fmtMoney(r.savings3vsC2)}
        </td>
      `;
      tbody.appendChild(tr);
    });

    // Checklist
    renderChecklist();
    renderProSection();
    saveState();
  }

  function renderChecklist() {
    const container = document.getElementById("checklistContainer");
    container.innerHTML = "";
    let total = 0;
    let done = 0;

    CHECKLIST_PHASES.forEach((phase) => {
      const box = document.createElement("div");
      box.className = "phase-box";
      const h3 = document.createElement("h3");
      h3.textContent = phase.title;
      box.appendChild(h3);

      phase.items.forEach((item) => {
        total += 1;
        const checked = Boolean(state.checks[item.id]);
        if (checked) done += 1;

        const label = document.createElement("label");
        label.className = "check-item" + (checked ? " done" : "");
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = checked;
        cb.dataset.checkId = item.id;
        const span = document.createElement("span");
        span.textContent = item.text;

        label.appendChild(cb);
        label.appendChild(span);
        box.appendChild(label);
      });

      container.appendChild(box);
    });

    const pct = total ? Math.round((done / total) * 100) : 0;
    document.getElementById("checkProgressText").textContent = `${done} / ${total} steps verified (${pct}%)`;
    document.getElementById("checkProgressFill").style.width = pct + "%";
  }

  function renderProSection() {
    const statusEl = document.getElementById("proStatusBadge");
    const fleetPanel = document.getElementById("proFleetPanel");
    const unlockForm = document.getElementById("proUnlockArea");
    const buyBtn = document.getElementById("buyProBtn");

    if (buyBtn) {
      if (CFG.checkoutUrl) {
        buyBtn.href = CFG.checkoutUrl;
        buyBtn.textContent = `Get Offline Pro ZIP (${CFG.priceLabel})`;
      } else {
        buyBtn.href = "#pro-section";
        buyBtn.textContent = `Pro Offline Bundle (${CFG.priceLabel} — Checkout Link Pending)`;
      }
    }

    if (state.proUnlocked) {
      statusEl.textContent = "PRO UNLOCKED";
      statusEl.className = "pill good";
      fleetPanel.style.display = "block";
      unlockForm.style.display = "none";
      renderFleetTable();
    } else {
      statusEl.textContent = `FREE MODE — PRO ${CFG.priceLabel}`;
      statusEl.className = "pill warn";
      fleetPanel.style.display = "none";
      unlockForm.style.display = "block";
    }
  }

  function renderFleetTable() {
    const tbody = document.getElementById("fleetTableBody");
    tbody.innerHTML = "";
    const c2Row = state.providers.find((p) => p.id === "c2-onestorage");
    const alts = state.providers.filter((p) => p.id !== "c2-onestorage");

    let sumC2 = 0;
    let sumBest = 0;

    state.fleet.forEach((nas, idx) => {
      const c2Ann = calcProviderAnnual(c2Row, nas.usedGb);
      let bestAlt = alts[0];
      let bestAnn = calcProviderAnnual(bestAlt, nas.usedGb);
      alts.forEach((a) => {
        const ann = calcProviderAnnual(a, nas.usedGb);
        if (ann < bestAnn) {
          bestAnn = ann;
          bestAlt = a;
        }
      });
      sumC2 += c2Ann;
      sumBest += bestAnn;

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td><strong>${escapeHtml(nas.name)}</strong></td>
        <td class="num">${Number(nas.usedGb)} GB</td>
        <td class="num">${escapeHtml(nas.renewalDate || "—")}</td>
        <td class="num">${fmtMoney(c2Ann)}/yr</td>
        <td>${escapeHtml(bestAlt.name)} (${fmtMoney(bestAnn)}/yr)</td>
        <td class="num" style="color:var(--good)">+${fmtMoney((c2Ann - bestAnn) * 3)}</td>
        <td><button type="button" data-remove-nas="${idx}">Remove</button></td>
      `;
      tbody.appendChild(tr);
    });

    document.getElementById("fleetSummary").textContent =
      `Fleet Total (${state.fleet.length} NAS): C2 OneStorage ${fmtMoney(sumC2)}/yr vs Best Alternative ${fmtMoney(sumBest)}/yr — Estimated 3-Year Savings: ${fmtMoney((sumC2 - sumBest) * 3)}`;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime || "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function buildMarkdownChecklist(includeFleet) {
    const c2Row = state.providers.find((p) => p.id === "c2-onestorage");
    const c2Ann = calcProviderAnnual(c2Row, state.usedGb);
    const lines = [
      "# C2Exit — Synology C2 OneStorage Cost & Safe Migration Checklist",
      "",
      `- Generated: ${new Date().toISOString().slice(0, 10)} (100% offline)`,
      `- Used Storage: ${state.usedGb} GB | Currency: ${state.currency} | Renewal Date: ${state.renewalDate || "Not set"} | Auto-Renew: ${state.autoRenew.toUpperCase()}`,
      `- Estimated C2 OneStorage Cost: ${fmtMoney(c2Ann)}/yr (300 GB min tier 29.99/yr; 1 TB+ editable at ${fmtMoney(state.oneStorage1TbRate)}/yr)`,
      "- Fact Note: Starting Dec 22, 2026, legacy C2 plans with auto-renewal enabled transition to OneStorage on the next billing cycle; already-paid cycles are unaffected.",
      "- Safety Policy: This runbook intentionally excludes destructive deletion commands. Complete integrity check and test restore before disabling C2 auto-renewal.",
      "",
      "## Editable Provider Comparison (Annual / 3-Year TCO)",
      "",
      "| Provider | Protocol | Annual | 3-Year TCO | 3-Year Savings vs C2 |",
      "|---|---|---:|---:|---:|",
    ];
    state.providers.forEach((p) => {
      const ann = calcProviderAnnual(p, state.usedGb);
      const sav3 = (c2Ann - ann) * 3;
      lines.push(`| ${p.name} | ${p.protocol} | ${fmtMoney(ann)} | ${fmtMoney(ann * 3)} | ${p.id === "c2-onestorage" ? "Baseline" : fmtMoney(sav3)} |`);
    });

    lines.push("", "## Safe Hyper Backup Migration Checklist", "");
    CHECKLIST_PHASES.forEach((phase) => {
      lines.push(`### ${phase.title}`);
      phase.items.forEach((item) => {
        const mark = state.checks[item.id] ? "x" : " ";
        lines.push(`- [${mark}] ${item.text}`);
      });
      lines.push("");
    });

    if (includeFleet && state.fleet.length) {
      lines.push("## Multi-NAS Fleet Summary (Pro)", "");
      lines.push("| NAS | Used GB | Renewal Date | C2 OneStorage/yr |");
      lines.push("|---|---:|---|---:|");
      state.fleet.forEach((n) => {
        lines.push(`| ${n.name} | ${n.usedGb} | ${n.renewalDate || "—"} | ${fmtMoney(calcProviderAnnual(c2Row, n.usedGb))} |`);
      });
      lines.push("");
    }
    return lines.join("\n");
  }

  function buildIcsCalendar() {
    const events = [];
    const targets = state.fleet.length
      ? state.fleet.map((n) => ({ name: n.name, date: n.renewalDate }))
      : [{ name: "Synology NAS", date: state.renewalDate }];

    targets.forEach((t, idx) => {
      if (!t.date || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) return;
      const dt = t.date.replace(/-/g, "");
      events.push(
        "BEGIN:VEVENT",
        `UID:c2exit-${idx}-${dt}@offline.local`,
        `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
        `DTSTART;VALUE=DATE:${dt}`,
        `SUMMARY:Synology C2 Auto-Renewal Cutoff — ${t.name}`,
        "DESCRIPTION:Verify parallel Hyper Backup integrity check and test restore before disabling Synology C2 auto-renewal. Generated offline by C2Exit.",
        "BEGIN:VALARM",
        "TRIGGER:-P7D",
        "ACTION:DISPLAY",
        `DESCRIPTION:7 days until Synology C2 renewal for ${t.name} — verify test restore`,
        "END:VALARM",
        "BEGIN:VALARM",
        "TRIGGER:-P2D",
        "ACTION:DISPLAY",
        `DESCRIPTION:48 hours until Synology C2 renewal for ${t.name} — check auto-renew toggle`,
        "END:VALARM",
        "END:VEVENT"
      );
    });

    return [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//C2Exit//Offline Synology C2 Migration Tool//EN",
      ...events,
      "END:VCALENDAR",
    ].join("\r\n");
  }

  function buildCsvExport() {
    const c2Row = state.providers.find((p) => p.id === "c2-onestorage");
    const c2Ann = calcProviderAnnual(c2Row, state.usedGb);
    const rows = [["Provider", "Protocol", "Currency", "Used_GB", "Annual_Cost", "TCO_3Yr", "TCO_5Yr", "Savings_3Yr_vs_C2"]];
    state.providers.forEach((p) => {
      const ann = calcProviderAnnual(p, state.usedGb);
      rows.push([
        `"${p.name.replace(/"/g, '""')}"`,
        `"${p.protocol.replace(/"/g, '""')}"`,
        state.currency,
        state.usedGb,
        ann.toFixed(2),
        (ann * 3).toFixed(2),
        (ann * 5).toFixed(2),
        ((c2Ann - ann) * 3).toFixed(2),
      ]);
    });
    return rows.map((r) => r.join(",")).join("\n");
  }

  function wireEvents() {
    ["usedGb", "legacyTier", "legacyAnnualCost", "currency", "renewalDate", "autoRenew", "oneStorage1TbRate"].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("input", () => {
        if (id === "usedGb") state.usedGb = Math.max(1, Number(el.value) || 1);
        else if (id === "legacyTier") {
          state.legacyTier = el.value;
          if (el.value === "100gb") { state.legacyAnnualCost = 9.99; document.getElementById("legacyAnnualCost").value = 9.99; }
          else if (el.value === "300gb") { state.legacyAnnualCost = 24.99; document.getElementById("legacyAnnualCost").value = 24.99; }
          else if (el.value === "1tb") { state.legacyAnnualCost = 69.99; document.getElementById("legacyAnnualCost").value = 69.99; }
        } else if (id === "legacyAnnualCost") state.legacyAnnualCost = Math.max(0, Number(el.value) || 0);
        else if (id === "currency") state.currency = el.value;
        else if (id === "renewalDate") state.renewalDate = el.value;
        else if (id === "autoRenew") state.autoRenew = el.value;
        else if (id === "oneStorage1TbRate") state.oneStorage1TbRate = Math.max(0, Number(el.value) || 0);
        render();
      });
    });

    document.getElementById("providerTableBody").addEventListener("input", (e) => {
      const inp = e.target;
      if (!inp.dataset || !inp.dataset.pid) return;
      const p = state.providers.find((x) => x.id === inp.dataset.pid);
      if (!p) return;
      p[inp.dataset.field] = Math.max(0, Number(inp.value) || 0);
      render();
    });

    document.getElementById("resetRatesBtn").addEventListener("click", () => {
      state.providers = cloneDefaults();
      state.oneStorage1TbRate = 79.99;
      document.getElementById("oneStorage1TbRate").value = 79.99;
      render();
    });

    document.getElementById("checklistContainer").addEventListener("change", (e) => {
      const cb = e.target;
      if (cb.dataset && cb.dataset.checkId) {
        state.checks[cb.dataset.checkId] = cb.checked;
        renderChecklist();
        saveState();
      }
    });

    document.getElementById("exportMdBtn").addEventListener("click", () => {
      downloadFile("c2exit-migration-checklist.md", buildMarkdownChecklist(false), "text/markdown;charset=utf-8");
    });

    document.getElementById("printBtn").addEventListener("click", () => window.print());

    document.getElementById("unlockProBtn").addEventListener("click", () => {
      const val = (document.getElementById("proCodeInput").value || "").trim().toUpperCase();
      const msg = document.getElementById("proUnlockMsg");
      if (/^C2EXIT-PRO-[A-Z0-9]{4,}$/.test(val)) {
        state.proUnlocked = true;
        state.proCode = val;
        msg.textContent = "Pro unlocked locally in your browser.";
        renderProSection();
        saveState();
      } else {
        msg.textContent = "Enter a valid code matching C2EXIT-PRO-XXXX (or use the pre-unlocked Pro offline ZIP).";
      }
    });

    document.getElementById("addNasBtn").addEventListener("click", () => {
      const name = (document.getElementById("fleetNasName").value || "").trim() || `NAS-${state.fleet.length + 1}`;
      const gb = Math.max(1, Number(document.getElementById("fleetNasGb").value) || 100);
      const rdate = document.getElementById("fleetNasDate").value || state.renewalDate;
      state.fleet.push({ id: "nas-" + Date.now(), name, usedGb: gb, legacyTier: "custom", legacyCost: 9.99, renewalDate: rdate });
      document.getElementById("fleetNasName").value = "";
      renderFleetTable();
      saveState();
    });

    document.getElementById("fleetTableBody").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-remove-nas]");
      if (!btn) return;
      const idx = Number(btn.dataset.removeNas);
      if (Number.isInteger(idx) && idx >= 0 && idx < state.fleet.length) {
        state.fleet.splice(idx, 1);
        renderFleetTable();
        saveState();
      }
    });

    document.getElementById("exportFleetMdBtn").addEventListener("click", () => {
      downloadFile("c2exit-fleet-runbook.md", buildMarkdownChecklist(true), "text/markdown;charset=utf-8");
    });
    document.getElementById("exportCsvBtn").addEventListener("click", () => {
      downloadFile("c2exit-cost-comparison.csv", buildCsvExport(), "text/csv;charset=utf-8");
    });
    document.getElementById("exportIcsBtn").addEventListener("click", () => {
      downloadFile("c2exit-renewal-reminders.ics", buildIcsCalendar(), "text/calendar;charset=utf-8");
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadState();
    syncInputsFromState();
    wireEvents();
    render();
  });
})();
