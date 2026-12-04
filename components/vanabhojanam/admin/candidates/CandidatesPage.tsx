"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CheckCheck, Clock, Download, IndianRupee, ShieldCheck, UserCheck, Users } from "lucide-react";
import { candidatesApi } from "@/lib/vanabhojanam/api";
import { useAsyncData, useDebouncedValue, usePagination } from "@/lib/vanabhojanam/hooks";
import { exportToExcel } from "@/lib/vanabhojanam/exportExcel";
import { areaKey, areaOptions, inDateRange, matchesSearch, uniqueSorted } from "@/lib/vanabhojanam/filters";
import { formatDateTime, formatDateTimeIST, formatINR } from "@/lib/vanabhojanam/format";
import { getErrorMessage } from "@/lib/vanabhojanam/http";
import { vbToast } from "@/lib/vanabhojanam/hooks";
import { matchesTeam, NO_TEAM, TEAMS_BY_GENDER } from "@/lib/vanabhojanam/teams";
import { useVbAuth } from "../../context/VbAuthContext";
import { useAdminEvent } from "../../context/AdminEventContext";
import { ErrorNotice, PageSpinner } from "../../ui/Feedback";
import { vbButtonClass, VbButton } from "../../ui/Button";
import ConfirmDialog from "../../ui/ConfirmDialog";
import {
  type Column, DataTable, EventSwitcher, FilterBar, InputFilter, PageHeader, Pagination, SelectFilter, StatCard, StatusChips,
} from "../AdminKit";
import { candidateColumns, candidateRowClass } from "./candidateColumns";
import CandidateDetailModal from "./CandidateDetailModal";
import RazorpayCheck from "./RazorpayCheck";
import { useCandidateActions } from "./useCandidateActions";
import { awaitingApproval, matchesApproval } from "./needsApproval";
import { ACTION_COPY, PAYMENT_COLORS, PAYMENT_STATUSES } from "./constants";

const PAGE_SIZE = 50;

const toExcelRow = (row: any, index: number) => ({
  "S.No": index + 1,
  Name: row.name,
  Gender: row.gender,
  Team: row.team || "",
  Email: row.email,
  Area: row.area,
  College: row.college,
  "Company Name": row.companyName,
  Course: row.course,
  "College/Working": row.collegeOrWorking,
  Year: row.year,
  Phone: row.whatsappNumber,
  "Order ID": row.orderId,
  "Payment Amount": row.paymentAmount,
  "Payment Date": formatDateTime(row.paymentDate),
  "Payment Status": row.paymentStatus,
  "Payment Method": row.paymentMethod,
  "How Found": row.howDidYouKnow || "Not specified",
  "Registration Date": formatDateTimeIST(row.registrationDate),
  "Student ID Card URL": row.studentIdCardUrl || "N/A",
  Attendance: row.attendance ? "Yes" : "No",
  "Admin Action": row.adminAction || "Pending",
  "Admin Action Date": formatDateTime(row.adminActionDate),
  "Receipt No": row.receipt,
});

const TYPE_OPTIONS = [{ value: "College", label: "Students" }, { value: "Working", label: "Working" }];
const APPROVAL_OPTIONS = [
  { value: "verify", label: "To verify" },
  { value: "Accepted", label: "Accepted" },
  { value: "Rejected", label: "Rejected" },
];

const TEAM_GROUPS = [
  { gender: "Male", label: "Boys", active: "bg-sky-600 border-sky-600 text-white" },
  { gender: "Female", label: "Girls", active: "bg-purple-600 border-purple-600 text-white" },
] as const;

export default function CandidatesPage() {
  const readOnly = useVbAuth().role === "viewer"; // devotees look, they never change anything
  const { selected: eventId, loaded, events } = useAdminEvent();
  const { data: rawData, loading, error, reload, setData } = useAsyncData<any[]>(
    (signal) => (loaded ? candidatesApi.list(eventId, signal) : Promise.resolve([])),
    [],
    [eventId, loaded]
  );
  const data = useMemo(() => rawData ?? [], [rawData]);
  const eventName = events.find((e) => e._id === eventId)?.name;
  const [filters, setFilters] = useState({ college: "", area: "", gender: "", team: "", type: "", approval: "", payment: "", start: "", end: "", search: "" });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isDetailOpen, setDetailOpen] = useState(false);
  const closeDetail = useCallback(() => setDetailOpen(false), []);
  const search = useDebouncedValue(filters.search);

  const setFilter = (name: keyof typeof filters) => (value: string) => setFilters((prev) => ({ ...prev, [name]: value }));
  // The "Awaiting action" card: show the students still to verify in the table (click again to clear).
  const toggleVerify = () => setFilters((prev) => ({ ...prev, approval: prev.approval === "verify" ? "" : "verify", payment: "" }));

  const handleUpdated = useCallback(
    (id: string, patch: Record<string, any>) => setData((prev) => (prev || []).map((c) => (c._id === id ? { ...c, ...patch } : c))),
    [setData]
  );
  const dataRef = useRef(data);
  dataRef.current = data;
  const getCandidate = useCallback((id: string) => dataRef.current.find((c) => c._id === id), []);
  const actions = useCandidateActions({ onUpdated: handleUpdated, getCandidate, onStart: closeDetail });

  const selected = useMemo(() => data.find((c) => c._id === selectedId) || null, [data, selectedId]);
  const colleges = useMemo(() => uniqueSorted(data.map((c) => c.college)), [data]);
  const areas = useMemo(() => areaOptions(data.map((c) => c.area)), [data]);

  // Everything except the team and the status chip, so the team counts and each chip can show how many they would give.
  const scopeFiltered = useMemo(
    () =>
      data.filter(
        (c) =>
          (!filters.college || c.college === filters.college) &&
          (!filters.gender || c.gender === filters.gender) &&
          (!filters.area || areaKey(c.area) === filters.area) &&
          (!filters.type || c.collegeOrWorking === filters.type) &&
          matchesApproval(c, filters.approval) &&
          inDateRange(c.registrationDate, filters.start, filters.end) &&
          matchesSearch([c.name, c.email, c.whatsappNumber, c.college, c.companyName, c.area], search)
      ),
    [data, filters.college, filters.gender, filters.area, filters.type, filters.approval, filters.start, filters.end, search]
  );
  const baseFiltered = useMemo(() => scopeFiltered.filter((c) => matchesTeam(c, filters.team)), [scopeFiltered, filters.team]);

  // Head count of every team (zero included), following the other filters. Teams are given at the gate scan.
  const teamCounts = useMemo(() => {
    const counts = new Map<string, number>();
    scopeFiltered.forEach((c) => c.team && counts.set(c.team, (counts.get(c.team) || 0) + 1));
    const groups = TEAM_GROUPS.map((g) => ({ ...g, teams: TEAMS_BY_GENDER[g.gender].map((name) => ({ name, count: counts.get(name) || 0 })) }));
    const inTeams = groups.reduce((sum, g) => sum + g.teams.reduce((n, t) => n + t.count, 0), 0);
    return { groups, inTeams, none: scopeFiltered.filter((c) => !c.team).length };
  }, [scopeFiltered]);
  const teamOptions = [
    ...teamCounts.groups.flatMap((g) => g.teams.map((t) => ({ value: t.name, label: `${t.name} (${t.count})` }))),
    { value: NO_TEAM, label: `No team yet (${teamCounts.none})` },
  ];
  const toggleTeam = (team: string) => setFilters((prev) => ({ ...prev, team: prev.team === team ? "" : team }));
  const filtered = useMemo(
    () => (filters.payment ? baseFiltered.filter((c) => c.paymentStatus === filters.payment) : baseFiltered),
    [baseFiltered, filters.payment]
  );

  // The cards follow the filters: pick Students or Working (or a college, dates, a status) and the totals change with them.
  const overview = useMemo(() => {
    const paid = filtered.filter((c) => c.paymentStatus === "Paid");
    const sumOf = (type: string) => paid.filter((c) => c.collegeOrWorking === type).reduce((sum, c) => sum + (Number(c.paymentAmount) || 0), 0);
    return {
      total: filtered.length,
      paid: paid.length,
      revenue: paid.reduce((sum, c) => sum + (Number(c.paymentAmount) || 0), 0),
      students: sumOf("College"),
      working: sumOf("Working"),
      attended: filtered.filter((c) => c.attendance).length,
      awaiting: filtered.filter(awaitingApproval).length,
    };
  }, [filtered]);

  // Each status pill shows how many people and how much money: success (Paid), Pending, Failed and Refunded.
  const chips = useMemo(
    () => [
      { value: "", label: "All", count: baseFiltered.length, color: "brand" },
      ...PAYMENT_STATUSES.map((s) => {
        const rows = baseFiltered.filter((c) => c.paymentStatus === s);
        return {
          value: s,
          label: s,
          count: rows.length,
          amount: formatINR(rows.reduce((sum, c) => sum + (Number(c.paymentAmount) || 0), 0)),
          color: PAYMENT_COLORS[s],
        };
      }),
    ],
    [baseFiltered]
  );

  const { page, setPage, pageCount, pageItems, offset } = usePagination(filtered, PAGE_SIZE);

  const openCandidate = useCallback((candidate: any) => {
    setSelectedId(candidate._id);
    setDetailOpen(true);
  }, []);

  const handleExport = () => {
    const teamPart = filters.team && (filters.team === NO_TEAM ? "no-team" : `team-${filters.team}`);
    const fileName = `candidates-${[eventName || "all-events", teamPart].filter(Boolean).join("-").replace(/\s+/g, "-")}.xlsx`;
    exportToExcel({ rows: filtered.map(toExcelRow), sheetName: filters.team && filters.team !== NO_TEAM ? filters.team : "Candidates", fileName });
  };

  // ── Bulk accept: tick students awaiting ID approval (or "select all shown") and accept them in one go.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const acceptable = useMemo(() => filtered.filter(awaitingApproval), [filtered]);
  const pickedRows = useMemo(() => acceptable.filter((c) => picked.has(c._id)), [acceptable, picked]);
  const togglePick = useCallback((id: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  }), []);
  const allPicked = acceptable.length > 0 && pickedRows.length === acceptable.length;
  const togglePickAll = () => setPicked(allPicked ? new Set() : new Set(acceptable.map((c) => c._id)));

  const runBulkAccept = async () => {
    const ids = pickedRows.map((c) => c._id);
    setBulkConfirm(false);
    if (!ids.length) return;
    setBulkBusy(true);
    ids.forEach((id) => handleUpdated(id, { _busy: true }));
    try {
      const result = await candidatesApi.bulkAccept(ids);
      (result.results || []).forEach((r: any) => handleUpdated(r.id, r.ok && r.data ? { ...r.data, _busy: false } : { _busy: false }));
      setPicked(new Set());
      vbToast({
        title: `Accepted ${result.accepted} of ${result.total} students`,
        description: result.failed ? `${result.failed} could not be accepted. Open them to see why and try again.` : "WhatsApp messages and QR passes sent.",
        status: result.failed ? "warning" : "success",
        duration: result.failed ? 8000 : 4000,
      });
    } catch (err) {
      ids.forEach((id) => handleUpdated(id, { _busy: false }));
      vbToast({ title: "Bulk accept failed", description: getErrorMessage(err), status: "error", duration: 6000 });
    } finally {
      setBulkBusy(false);
    }
  };

  const columns = useMemo<Column<any>[]>(() => {
    if (readOnly) return candidateColumns;
    const select: Column<any> = {
      key: "select",
      header: (
        <input
          type="checkbox"
          aria-label="Select all students awaiting approval"
          className="h-4 w-4 cursor-pointer accent-green-600"
          checked={allPicked}
          disabled={acceptable.length === 0}
          onChange={togglePickAll}
        />
      ),
      render: (c) =>
        awaitingApproval(c) ? (
          <input
            type="checkbox"
            aria-label={`Select ${c.name}`}
            className="h-4 w-4 cursor-pointer accent-green-600"
            checked={picked.has(c._id)}
            onClick={(e) => e.stopPropagation()}
            onChange={() => togglePick(c._id)}
          />
        ) : null,
    };
    return [select, ...candidateColumns];
  }, [readOnly, picked, allPicked, acceptable.length, togglePick]);

  const pendingCopy = actions.pending ? ACTION_COPY[actions.pending.action] : null;

  if (loading && data.length === 0) return <PageSpinner minH="60vh" />;

  return (
    <div>
      <PageHeader title="Candidate List" subtitle="Registrations, payments and approvals">
        <EventSwitcher />
        {!readOnly && <RazorpayCheck eventId={eventId} />}
        <Link href="/vanabhojanam/admin/attendance" className={vbButtonClass("outline", "md")}>
          <Clock size={16} />
          Go to Attendance
        </Link>
        <VbButton leftIcon={<Download size={16} />} onClick={handleExport} disabled={filtered.length === 0}>
          Export to Excel
        </VbButton>
      </PageHeader>

      <ErrorNotice error={error} onRetry={reload} fallback="Failed to fetch data" />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Registrations" value={overview.total} icon={Users} />
        <StatCard label="Paid" value={overview.paid} icon={CheckCheck} color="green" />
        <StatCard
          label="Revenue"
          value={overview.revenue}
          icon={IndianRupee}
          color="yellow"
          format={(n) => formatINR(n)}
          hint={filters.type ? `${overview.paid} paid` : `Students ${formatINR(overview.students)} · Working ${formatINR(overview.working)}`}
        />
        <StatCard
          label="Attended"
          value={overview.attended}
          icon={UserCheck}
          color="purple"
          hint={overview.paid ? `${Math.round((overview.attended / overview.paid) * 100)}% of paid` : undefined}
        />
        <StatCard
          label="Awaiting action"
          value={overview.awaiting}
          icon={Clock}
          color="orange"
          hint="Student IDs to verify"
          active={filters.approval === "verify"}
          onClick={overview.awaiting > 0 || filters.approval === "verify" ? toggleVerify : undefined}
        />
      </div>

      <FilterBar className="lg:grid-cols-3 xl:grid-cols-4">
        <SelectFilter label="Team" placeholder="All teams" value={filters.team} onChange={setFilter("team")} options={teamOptions} />
        <SelectFilter label="Gender" placeholder="All" value={filters.gender} onChange={setFilter("gender")} options={["Male", "Female"]} />
        <SelectFilter label="Type" placeholder="All types" value={filters.type} onChange={setFilter("type")} options={TYPE_OPTIONS} />
        <SelectFilter label="Student ID" placeholder="Any" value={filters.approval} onChange={setFilter("approval")} options={APPROVAL_OPTIONS} />
        <SelectFilter label="College" placeholder="All colleges" value={filters.college} onChange={setFilter("college")} options={colleges} />
        <SelectFilter label="Area" placeholder="All areas" value={filters.area} onChange={setFilter("area")} options={areas} />
        <InputFilter label="From" type="date" value={filters.start} onChange={setFilter("start")} />
        <InputFilter label="To" type="date" value={filters.end} onChange={setFilter("end")} />
        <InputFilter label="Search" placeholder="Name, email, phone, college..." value={filters.search} onChange={setFilter("search")} />
      </FilterBar>

      <div className="mb-4 rounded-2xl border border-black/10 bg-white p-3">
        <p className="mb-2 text-xs font-semibold">Teams (click to filter, then Export to Excel for that team)</p>
        {teamCounts.groups.map((g) => (
          <div key={g.gender} className="mb-2 flex flex-wrap items-center gap-2">
            <span className="w-12 text-xs font-bold uppercase text-gray-600">{g.label}</span>
            {g.teams.map((t) => {
              const active = filters.team === t.name;
              return (
                <button
                  key={t.name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleTeam(t.name)}
                  className={`flex h-[32px] items-center gap-2 rounded-full border px-3 text-sm font-bold transition-all ${active ? g.active : "border-black/10 bg-white hover:border-gray-400"}`}
                >
                  {t.name}
                  <span className={`rounded-full px-2 text-xs ${active ? "bg-white/25" : "bg-black/5"}`}>{t.count}</span>
                </button>
              );
            })}
          </div>
        ))}
        <p className="text-xs text-gray-600">
          {teamCounts.inTeams} in teams · {teamCounts.none} without a team yet
          {filters.team === NO_TEAM && " (showing: no team yet)"}
        </p>
      </div>

      {!readOnly && acceptable.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl border border-green-200 bg-green-50 p-3">
          <ShieldCheck size={18} className="text-green-700" />
          <p className="text-sm">
            <b>{pickedRows.length}</b> of {acceptable.length} students awaiting ID approval selected
          </p>
          <VbButton size="sm" variant="outline" onClick={togglePickAll} disabled={bulkBusy}>
            {allPicked ? "Clear selection" : `Select all ${acceptable.length}`}
          </VbButton>
          <VbButton size="sm" variant="success" leftIcon={<CheckCheck size={16} />} onClick={() => setBulkConfirm(true)} disabled={pickedRows.length === 0} loading={bulkBusy}>
            Accept selected ({pickedRows.length})
          </VbButton>
        </div>
      )}

      <div className="mb-3">
        <StatusChips options={chips} value={filters.payment} onChange={setFilter("payment")} />
        <p className="mt-2 text-xs text-gray-600">Showing {filtered.length} records. Click any row for details{readOnly ? "" : " and actions"}.</p>
      </div>

      <DataTable columns={columns} rows={pageItems} offset={offset} onRowClick={openCandidate} rowClassName={candidateRowClass} emptyText="No candidates found." />
      <Pagination page={page} pageCount={pageCount} onChange={setPage} total={filtered.length} offset={offset} pageSize={PAGE_SIZE} />

      <CandidateDetailModal
        candidate={selected}
        isOpen={isDetailOpen}
        onClose={closeDetail}
        onAction={actions.request}
        busy={actions.busyId === selected?._id}
        readOnly={readOnly}
      />

      <ConfirmDialog isOpen={bulkConfirm} onClose={() => setBulkConfirm(false)} onConfirm={runBulkAccept} tone="success" confirmLabel={`Accept ${pickedRows.length}`}>
        Accept the student ID of <strong>{pickedRows.length}</strong> student{pickedRows.length === 1 ? "" : "s"}?
        <p className="mt-2 text-sm text-gray-600">Each one gets the WhatsApp acceptance message and their entry QR.</p>
      </ConfirmDialog>

      <ConfirmDialog
        isOpen={Boolean(actions.pending)}
        onClose={actions.cancel}
        onConfirm={actions.confirm}
        tone={pendingCopy?.tone}
        confirmLabel={`Confirm ${actions.pending?.action ?? ""}`}
      >
        {pendingCopy && actions.pending && (
          <>
            Are you sure you want to <strong>{actions.pending.action}</strong> {pendingCopy.target}?
            <p className="mt-2 text-sm text-gray-600">{pendingCopy.note}</p>
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}
