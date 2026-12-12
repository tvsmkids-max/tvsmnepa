import { useState } from "react";
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton,
  Paper, Skeleton, Stack, Tab, Tabs, TextField, Tooltip, Typography, useTheme,
} from "@mui/material";
import { useSnackbar } from "notistack";
import AddOutlinedIcon from "@mui/icons-material/AddOutlined";
import BlockOutlinedIcon from "@mui/icons-material/BlockOutlined";
import ContentCopyOutlinedIcon from "@mui/icons-material/ContentCopyOutlined";
import DeleteOutlineOutlinedIcon from "@mui/icons-material/DeleteOutlineOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import LinkOutlinedIcon from "@mui/icons-material/LinkOutlined";
import OpenInNewOutlinedIcon from "@mui/icons-material/OpenInNewOutlined";

import ConfirmDialog from "../../components/common/ConfirmDialog";
import PageHeader from "../../components/common/PageHeader";
import UsageLogPanel from "./UsageLogPanel";
import { appleTokens } from "../../themes/appleTokens";
import { useAccessUrls, useCreateAccessUrl, useUpdateAccessUrl, useRevokeAccessUrl, useDeleteAccessUrl } from "../../hooks/useManagement";
import { useIntegrationFeatures } from "../../hooks/useAccessLogs";

const fmt = (d) => (d ? new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Never");
const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const fullUrl = (secretKey) => `${window.location.origin}/management/attendance/${secretKey}`;

function LinkDialog({ editing, onClose, onSave, saving }) {
  const [label, setLabel] = useState(editing?.label || "");
  const [expiresAt, setExpiresAt] = useState(day(editing?.expiresAt));
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
      <DialogTitle sx={{ fontWeight: 700 }}>{editing ? "Edit link" : "New management link"}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField size="small" fullWidth label="Who is it for?" placeholder="e.g. Principal, Trust members" value={label} onChange={(e) => setLabel(e.target.value)} />
          <TextField size="small" fullWidth type="date" label="Expires on (optional)" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} InputLabelProps={{ shrink: true }} helperText="After this date the link stops working. Empty = never." />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button color="inherit" onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={saving} onClick={() => onSave({ label: label.trim() || "Management Dashboard", expiresAt: expiresAt || null })} startIcon={saving ? <CircularProgress size={16} color="inherit" /> : null}>
          {editing ? "Save changes" : "Create link"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default function ManagementLinksPage() {
  const t = appleTokens(useTheme().palette.mode === "dark");
  const { enqueueSnackbar } = useSnackbar();
  const [tab, setTab] = useState(0);
  const { data: links = [], isLoading } = useAccessUrls();
  const { data: features } = useIntegrationFeatures();
  const createM = useCreateAccessUrl();
  const updateM = useUpdateAccessUrl();
  const revokeM = useRevokeAccessUrl();
  const deleteM = useDeleteAccessUrl();

  const [dialog, setDialog] = useState(null); // null | "new" | link
  const [created, setCreated] = useState("");
  const [confirmRevoke, setConfirmRevoke] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const copy = async (text, msg = "Link copied") => {
    try {
      await navigator.clipboard.writeText(text);
      enqueueSnackbar(msg, { variant: "success", autoHideDuration: 2000 });
    } catch {
      enqueueSnackbar("Could not copy", { variant: "error" });
    }
  };

  const save = async (body) => {
    try {
      if (dialog && dialog !== "new") await updateM.mutateAsync({ id: dialog._id, ...body });
      else {
        const res = await createM.mutateAsync(body);
        const key = res?.data?.data?.secretKey;
        if (key) setCreated(fullUrl(key));
      }
      setDialog(null);
    } catch {
      /* the hook shows the error */
    }
  };

  return (
    <Box>
      <PageHeader
        title="Management Links"
        subtitle="Private links that show the attendance dashboard to your trustees or principal, with no sign-in."
        actionLabel="New link"
        actionIcon={<AddOutlinedIcon />}
        onAction={() => setDialog("new")}
      />

      {features && features.managementLinks === false && (
        <Alert severity="warning" sx={{ mb: 2, borderRadius: 2 }}>Management links are turned off for your school by the platform owner. Existing links will not open until it is turned back on. Please contact support.</Alert>
      )}

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2.5 }}>
        <Tab label="Links" />
        <Tab label="Usage log" />
      </Tabs>

      {tab === 0 && (
        <>
          <Alert severity="info" sx={{ mb: 2, borderRadius: 2 }}>
            Anyone with a link can see this school&apos;s attendance dashboard. A link is shown only once when it is created, so copy it then. Revoke a link at any time if it reaches the wrong person.
          </Alert>
          {isLoading ? (
            <Stack spacing={1.5}><Skeleton variant="rounded" height={96} /><Skeleton variant="rounded" height={96} /></Stack>
          ) : links.length === 0 ? (
            <Paper variant="outlined" sx={{ p: 5, borderRadius: 3, textAlign: "center" }}>
              <Box sx={{ width: 48, height: 48, mx: "auto", mb: 1.5, borderRadius: 3, bgcolor: t.brandSoft, color: t.brand, display: "flex", alignItems: "center", justifyContent: "center" }}><LinkOutlinedIcon /></Box>
              <Typography fontWeight={700}>No links yet</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>Create a link to share the dashboard with school management.</Typography>
              <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => setDialog("new")}>New link</Button>
            </Paper>
          ) : (
            <Stack spacing={1.5}>
              {links.map((l) => {
                const expired = l.expiresAt && new Date(l.expiresAt) < new Date();
                const canCopy = !!l.secretKey; // older links only; new ones are shown once
                return (
                  <Paper key={l._id} variant="outlined" sx={{ p: 2, borderRadius: 3, opacity: l.isActive && !expired ? 1 : 0.7 }}>
                    <Stack direction="row" justifyContent="space-between" alignItems="flex-start" spacing={1}>
                      <Box sx={{ minWidth: 0 }}>
                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                          <Typography variant="subtitle1" fontWeight={700}>{l.label}</Typography>
                          <Chip size="small" variant="outlined" color={!l.isActive ? "default" : expired ? "warning" : "success"} label={!l.isActive ? "Revoked" : expired ? "Expired" : "Active"} />
                        </Stack>
                        <Typography variant="caption" sx={{ fontFamily: "monospace", color: t.mute }}>
                          {l.keyHint ? `${l.keyHint}••••••••••••` : "link"}
                        </Typography>
                      </Box>
                      <Stack direction="row" spacing={0.5} flexShrink={0}>
                        {canCopy && <Tooltip title="Copy link"><IconButton size="small" onClick={() => copy(fullUrl(l.secretKey))}><ContentCopyOutlinedIcon fontSize="small" /></IconButton></Tooltip>}
                        {canCopy && l.isActive && <Tooltip title="Open"><IconButton size="small" onClick={() => window.open(fullUrl(l.secretKey), "_blank", "noopener")}><OpenInNewOutlinedIcon fontSize="small" /></IconButton></Tooltip>}
                        <Tooltip title="Edit name or expiry"><IconButton size="small" onClick={() => setDialog(l)}><EditOutlinedIcon fontSize="small" /></IconButton></Tooltip>
                        {l.isActive && <Tooltip title="Revoke (stop working)"><IconButton size="small" color="warning" onClick={() => setConfirmRevoke(l)}><BlockOutlinedIcon fontSize="small" /></IconButton></Tooltip>}
                        <Tooltip title="Delete"><IconButton size="small" color="error" onClick={() => setConfirmDelete(l)}><DeleteOutlineOutlinedIcon fontSize="small" /></IconButton></Tooltip>
                      </Stack>
                    </Stack>
                    <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap sx={{ mt: 1.5 }}>
                      <Typography variant="caption" color="text.secondary">Opened: <strong>{l.accessCount || 0} times</strong></Typography>
                      <Typography variant="caption" color="text.secondary">Last opened: <strong>{fmt(l.lastAccessedAt)}</strong></Typography>
                      {l.lastAccessIp && <Typography variant="caption" color="text.secondary">Last IP: <strong>{l.lastAccessIp}</strong></Typography>}
                      <Typography variant="caption" color="text.secondary">Expires: <strong>{l.expiresAt ? fmt(l.expiresAt) : "Never"}</strong></Typography>
                      <Typography variant="caption" color="text.secondary">Created: <strong>{fmt(l.createdAt)}</strong></Typography>
                    </Stack>
                  </Paper>
                );
              })}
            </Stack>
          )}
        </>
      )}

      {tab === 1 && <UsageLogPanel kind="management" keys={links} />}

      {dialog && <LinkDialog key={dialog === "new" ? "new" : dialog._id} editing={dialog === "new" ? null : dialog} onClose={() => setDialog(null)} onSave={save} saving={createM.isPending || updateM.isPending} />}

      <Dialog open={Boolean(created)} onClose={() => setCreated("")} maxWidth="sm" fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <DialogTitle sx={{ fontWeight: 700 }}>Copy this link now</DialogTitle>
        <DialogContent>
          <Alert severity="warning" sx={{ mb: 2, borderRadius: 2 }}>For security the link is shown only once. If you lose it, create a new one.</Alert>
          <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: t.page, border: "1px solid", borderColor: "divider" }}>
            <Typography variant="body2" sx={{ fontFamily: "monospace", wordBreak: "break-all" }}>{created}</Typography>
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button startIcon={<ContentCopyOutlinedIcon />} onClick={() => copy(created)}>Copy</Button>
          <Button variant="outlined" onClick={() => setCreated("")}>Done, I saved it</Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog open={Boolean(confirmRevoke)} title="Revoke this link?" message={`"${confirmRevoke?.label}" will stop opening straight away.`} confirmText="Revoke" severity="warning" loading={revokeM.isPending}
        onConfirm={async () => { try { await revokeM.mutateAsync(confirmRevoke._id); setConfirmRevoke(null); } catch { /* shown by hook */ } }} onClose={() => setConfirmRevoke(null)} />
      <ConfirmDialog open={Boolean(confirmDelete)} title="Delete this link?" message={`Permanently delete "${confirmDelete?.label}"? Its usage log stays.`} confirmText="Delete" severity="error" loading={deleteM.isPending}
        onConfirm={async () => { try { await deleteM.mutateAsync(confirmDelete._id); setConfirmDelete(null); } catch { /* shown by hook */ } }} onClose={() => setConfirmDelete(null)} />
    </Box>
  );
}
