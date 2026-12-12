import { useState } from "react";
import {
  Alert, Box, Button, Chip, MenuItem, Pagination, Paper, Skeleton, Stack, Table, TableBody, TableCell,
  TableHead, TableRow, TextField, Typography, useTheme,
} from "@mui/material";
import FileDownloadOutlinedIcon from "@mui/icons-material/FileDownloadOutlined";
import { useSnackbar } from "notistack";
import { useAccessLogs, useAccessSummary } from "../../hooks/useAccessLogs";
import accessLogApi from "../../api/accessLogApi";
import { appleTokens } from "../../themes/appleTokens";
import { gridTableSx } from "../../components/common/tableStyles";

const when = (d) =>
  new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });

const OUTCOME = { ok: ["Allowed", "success"], blocked: ["Blocked", "warning"], failed: ["Error", "error"] };

/** Requests per day as plain bars: no chart library needed. */
const DayBars = ({ series }) => {
  const t = appleTokens(useTheme().palette.mode === "dark");
  const max = Math.max(1, ...series.map((d) => d.total));
  return (
    <Box>
      <Box sx={{ display: "flex", alignItems: "flex-end", gap: "4px", height: 96 }}>
        {series.map((d) => (
          <Box key={d.date} title={`${d.date}: ${d.total} request${d.total === 1 ? "" : "s"}${d.problems ? `, ${d.problems} blocked or failed` : ""}`} sx={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%" }}>
            <Box sx={{ height: `${(d.problems / max) * 100}%`, bgcolor: t.bad, borderRadius: "3px 3px 0 0", minHeight: d.problems ? 2 : 0 }} />
            <Box sx={{ height: `${((d.total - d.problems) / max) * 100}%`, bgcolor: t.brand, borderRadius: d.problems ? 0 : "3px 3px 0 0", minHeight: d.total - d.problems ? 2 : 0 }} />
          </Box>
        ))}
      </Box>
      <Stack direction="row" justifyContent="space-between" sx={{ mt: 0.5 }}>
        <Typography variant="caption" color="text.secondary">{series[0]?.date.slice(5)}</Typography>
        <Typography variant="caption" color="text.secondary">{series[series.length - 1]?.date.slice(5)}</Typography>
      </Stack>
    </Box>
  );
};

/**
 * Usage log for API keys or management links: summary chart, filters, table, CSV export.
 * kind: "api" | "management". keys: [{ _id, label }] for the filter.
 */
export default function UsageLogPanel({ kind, keys = [] }) {
  const { enqueueSnackbar } = useSnackbar();
  const [page, setPage] = useState(1);
  const [keyId, setKeyId] = useState("");
  const [outcome, setOutcome] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [days, setDays] = useState(14);

  const filter = { kind, ...(keyId && { keyId }), ...(outcome && { outcome }), ...(from && { from }), ...(to && { to }) };
  const { data, isLoading } = useAccessLogs({ ...filter, page, limit: 20 });
  const { data: sum } = useAccessSummary({ kind, ...(keyId && { keyId }), days });

  const change = (setter) => (e) => {
    setter(e.target.value);
    setPage(1);
  };

  const download = async () => {
    try {
      const res = await accessLogApi.exportCsv(filter);
      const url = URL.createObjectURL(new Blob([res.data], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${kind === "api" ? "api" : "management-links"}-usage-log.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      enqueueSnackbar("Could not download the log", { variant: "error" });
    }
  };

  const total = sum ? sum.totals.ok + sum.totals.blocked + sum.totals.failed : 0;

  return (
    <Stack spacing={2.5}>
      <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3 }}>
        <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "flex-start", sm: "center" }} spacing={1} sx={{ mb: 2 }}>
          <Typography variant="subtitle1" fontWeight={700}>Requests per day</Typography>
          <TextField select size="small" value={days} onChange={(e) => setDays(Number(e.target.value))} sx={{ minWidth: 140 }}>
            {[7, 14, 30, 90].map((d) => <MenuItem key={d} value={d}>Last {d} days</MenuItem>)}
          </TextField>
        </Stack>
        {!sum ? <Skeleton variant="rounded" height={120} /> : (
          <Stack spacing={2}>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              <Chip label={`${total} requests`} />
              <Chip color="success" variant="outlined" label={`${sum.totals.ok} allowed`} />
              <Chip color="warning" variant="outlined" label={`${sum.totals.blocked} blocked`} />
              <Chip color="error" variant="outlined" label={`${sum.totals.failed} errors`} />
            </Stack>
            <DayBars series={sum.series} />
            {sum.topEndpoints.length > 0 && (
              <Typography variant="body2" color="text.secondary">
                Most used: {sum.topEndpoints.map((e) => `${e.endpoint} (${e.count})`).join(" · ")}
              </Typography>
            )}
          </Stack>
        )}
      </Paper>

      <Paper variant="outlined" sx={{ p: 2.5, borderRadius: 3 }}>
        <Stack direction={{ xs: "column", md: "row" }} spacing={1.5} sx={{ mb: 2 }} alignItems={{ md: "center" }}>
          <TextField select size="small" label={kind === "api" ? "API key" : "Link"} value={keyId} onChange={change(setKeyId)} sx={{ minWidth: 180 }}>
            <MenuItem value="">All</MenuItem>
            {keys.map((k) => <MenuItem key={k._id} value={k._id}>{k.label}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Result" value={outcome} onChange={change(setOutcome)} sx={{ minWidth: 140 }}>
            <MenuItem value="">All</MenuItem>
            <MenuItem value="ok">Allowed</MenuItem>
            <MenuItem value="blocked">Blocked</MenuItem>
            <MenuItem value="failed">Errors</MenuItem>
          </TextField>
          <TextField size="small" type="date" label="From" value={from} onChange={change(setFrom)} InputLabelProps={{ shrink: true }} />
          <TextField size="small" type="date" label="To" value={to} onChange={change(setTo)} InputLabelProps={{ shrink: true }} />
          <Box sx={{ flexGrow: 1 }} />
          <Button variant="outlined" startIcon={<FileDownloadOutlinedIcon />} onClick={download}>Download CSV</Button>
        </Stack>

        {isLoading ? <Skeleton variant="rounded" height={160} /> : data.rows.length === 0 ? (
          <Alert severity="info" sx={{ borderRadius: 2 }}>No requests recorded for this selection yet. Logs are kept for 90 days.</Alert>
        ) : (
          <Box sx={{ overflowX: "auto" }}>
            <Table size="small" sx={gridTableSx}>
              <TableHead>
                <TableRow>
                  <TableCell>Time</TableCell>
                  <TableCell>{kind === "api" ? "Key" : "Link"}</TableCell>
                  <TableCell>Data asked for</TableCell>
                  <TableCell>Result</TableCell>
                  <TableCell>IP</TableCell>
                  <TableCell align="right">ms</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data.rows.map((r) => {
                  const [label, color] = OUTCOME[r.outcome] || OUTCOME.failed;
                  return (
                    <TableRow key={r._id}>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{when(r.createdAt)}</TableCell>
                      <TableCell>{r.keyLabel || "—"}</TableCell>
                      <TableCell sx={{ fontFamily: "monospace", fontSize: 12 }}>{r.method} {r.endpoint || r.path}</TableCell>
                      <TableCell>
                        <Chip size="small" color={color} variant="outlined" label={`${label} · ${r.status}`} />
                        {r.reason && <Typography variant="caption" color="text.secondary" display="block">{r.reason}</Typography>}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: "nowrap" }}>{r.ip || "—"}</TableCell>
                      <TableCell align="right">{r.ms}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Box>
        )}
        {data && data.totalPages > 1 && (
          <Stack alignItems="center" sx={{ mt: 2 }}>
            <Pagination count={data.totalPages} page={page} onChange={(_, p) => setPage(p)} size="small" />
          </Stack>
        )}
      </Paper>
    </Stack>
  );
}
