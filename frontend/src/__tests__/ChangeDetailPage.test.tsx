import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { api } from '../api/client';
import { ChangeDetailPage } from '../pages/ChangeDetailPage';
import type { ChangeRequestDetail, ComparisonReport } from '../types';

vi.mock('../api/client', () => ({
  api: {
    getChange: vi.fn(),
    triggerPreCapture: vi.fn(),
    triggerPostCapture: vi.fn(),
    getReportEmailPreview: vi.fn(),
    resendReportEmail: vi.fn(),
    deleteChange: vi.fn(),
  },
}));

const mockReport: ComparisonReport = {
  id: 42,
  change_id: 7,
  device_id: 1,
  device_label: 'uec-abc-prd01',
  before_snapshot_id: 10,
  after_snapshot_id: 11,
  risk_level: 'HIGH',
  email_recipient: 'alex.rivera@netops.local',
  email_status: 'sent',
  email_error: null,
  email_sent_at: '2026-11-29T01:00:00Z',
  created_at: '2026-11-29T01:00:00Z',
  summary_stats: {
    device_label: 'uec-abc-prd01',
    before_raw_entries: 4442,
    after_raw_entries: 4411,
    before_unique_prefixes: 1775,
    after_unique_prefixes: 1766,
    removed_count: 1,
    added_count: 0,
    changed_count: 0,
    unchanged_count: 1766,
    total_differences: 1,
    important_count: 1,
    normal_count: 0,
    large_prefix_alert_count: 1,
    prespecified_alert_count: 0,
    large_prefix_threshold: 20,
    affected_ips_excluding_default: 262144,
    risk_level: 'HIGH',
  },
  report_payload: {
    device_label: 'uec-abc-prd01',
    risk_level: 'HIGH',
    executive_summary: 'Detected 1 prefix difference on uec-abc-prd01.',
    summary_stats: {
      device_label: 'uec-abc-prd01',
      before_raw_entries: 4442,
      after_raw_entries: 4411,
      before_unique_prefixes: 1775,
      after_unique_prefixes: 1766,
      removed_count: 1,
      added_count: 0,
      changed_count: 0,
      unchanged_count: 1766,
      total_differences: 1,
      important_count: 1,
      normal_count: 0,
      large_prefix_alert_count: 1,
      prespecified_alert_count: 0,
      large_prefix_threshold: 20,
      affected_ips_excluding_default: 262144,
      risk_level: 'HIGH',
    },
    important_entries: [
      {
        vrf: 'default',
        prefix: '10.132.0.0/14',
        prefix_len: 14,
        change_type: 'removed',
        before_paths: [
          {
            next_hop: '',
            interface: '',
            protocol: 'unknown',
            admin_distance: 15,
            metric: 50,
            peer_priority: null,
            raw_metric: '50 (AD:15)',
          },
        ],
        after_paths: [],
        removed_paths: [
          {
            next_hop: '',
            interface: '',
            protocol: 'unknown',
            admin_distance: 15,
            metric: 50,
            peer_priority: null,
            raw_metric: '50 (AD:15)',
          },
        ],
        added_paths: [],
        unchanged_path_count: 0,
        is_important: true,
        matched_rules: ['large_prefix'],
        importance_reasons: ['Large subnet mask (/14 <= /20) is missing'],
        severity: 'CRITICAL',
        affected_ip_count: 262144,
        fallback_status: 'no_covering_supernet',
        fallback_parent_prefix: null,
        fallback_parent_egress: null,
        active_path_changed: null,
        backup_only_changed: null,
        best_before_summary: null,
        best_after_summary: null,
        next_hop_changes: [],
        findings: [],
        explanation: 'Large subnet missing.',
      },
    ],
    normal_entries: [],
    all_entries: [],
    pipeline_stages: [],
  },
};
mockReport.report_payload.all_entries = mockReport.report_payload.important_entries;

function makeDetail(overrides: Partial<ChangeRequestDetail> = {}): ChangeRequestDetail {
  const nowIso = '2026-11-29T01:00:00Z';
  return {
    id: 7,
    chg_number: 'CHG0042108',
    title: 'SD-WAN Hub Route Policy Cutover',
    description: 'Cutover',
    scheduled_start: nowIso,
    scheduled_end: null,
    capture_scheduled_at: nowIso,
    engineer_name: 'Alex Rivera',
    engineer_email: 'alex.rivera@netops.local',
    status: 'completed',
    sync_source: 'mock',
    retry_count: 0,
    last_error: null,
    synced_at: nowIso,
    updated_at: nowIso,
    devices: [
      {
        id: 1,
        hostname: 'uec-abc-prd01',
        ip_address: '10.162.183.10',
        device_type: 'edgeconnect',
        connection_mode: 'mock',
        location: 'US-East',
        description: '',
        config_json: {},
        created_at: nowIso,
      },
    ],
    pre_snapshot_count: 1,
    post_snapshot_count: 1,
    report_count: 1,
    highest_risk_level: 'HIGH',
    snapshots: [
      {
        id: 10,
        device_id: 1,
        change_id: 7,
        device_label: 'uec-abc-prd01',
        phase: 'pre_change',
        source_type: 'collector',
        raw_entry_count: 4442,
        unique_prefix_count: 1775,
        captured_at: nowIso,
      },
      {
        id: 11,
        device_id: 1,
        change_id: 7,
        device_label: 'uec-abc-prd01',
        phase: 'post_change',
        source_type: 'collector',
        raw_entry_count: 4411,
        unique_prefix_count: 1766,
        captured_at: nowIso,
      },
    ],
    reports: [mockReport],
    ...overrides,
  };
}

function renderWithRoute() {
  return render(
    <MemoryRouter initialEntries={['/changes/7']}>
      <Routes>
        <Route path="/changes/:id" element={<ChangeDetailPage />} />
        <Route path="/" element={<div>Changes Home</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('ChangeDetailPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads change detail, runs pre/post capture, previews and resends email', async () => {
    vi.mocked(api.getChange).mockResolvedValue(makeDetail());
    vi.mocked(api.triggerPreCapture).mockResolvedValueOnce({
      succeeded_devices: ['uec-abc-prd01'],
      failed_devices: [],
    });
    vi.mocked(api.triggerPostCapture).mockResolvedValueOnce({
      succeeded_devices: ['uec-abc-prd01'],
      failed_devices: [],
      email_status: 'sent',
    });
    vi.mocked(api.getReportEmailPreview).mockResolvedValueOnce({
      subject: '[IMPORTANT: 1 Alert(s)] Route Comparison Report — CHG0042108',
      html: '<html><body><p>Preview Body</p></body></html>',
    });
    vi.mocked(api.resendReportEmail).mockResolvedValueOnce({
      status: 'sent',
      recipient_email: 'alex.rivera@netops.local',
      error: null,
    });

    const user = userEvent.setup();
    renderWithRoute();

    expect(await screen.findByText('CHG0042108')).toBeInTheDocument();
    expect(screen.getByText(/uec-abc-prd01 \(10\.162\.183\.10\)/)).toBeInTheDocument();

    // Trigger pre-capture
    await user.click(screen.getByRole('button', { name: /Capture Pre-Change Routes/i }));
    await waitFor(() => expect(api.triggerPreCapture).toHaveBeenCalledWith(7));
    expect(await screen.findByText(/Captured pre-change routing tables concurrently/i)).toBeInTheDocument();

    // Trigger post-capture
    await user.click(screen.getByRole('button', { name: /Trigger Post-Change & Send Report/i }));
    await waitFor(() => expect(api.triggerPostCapture).toHaveBeenCalledWith(7));
    expect(await screen.findByText(/Email delivery: sent/i)).toBeInTheDocument();

    // Preview HTML email modal
    await user.click(screen.getByRole('button', { name: /Email Preview/i }));
    expect(await screen.findByText(/HTML Email Preview/i)).toBeInTheDocument();
    expect(screen.getByTitle('Email report preview')).toBeInTheDocument();

    // Close preview modal
    const modalHeading = screen.getByText(/HTML Email Preview/i);
    const closeBtn = modalHeading.parentElement?.parentElement?.querySelector('button');
    expect(closeBtn).toBeTruthy();
    await user.click(closeBtn as HTMLButtonElement);
    expect(screen.queryByText(/HTML Email Preview/i)).not.toBeInTheDocument();

    // Resend email
    await user.click(screen.getByRole('button', { name: /Resend Email/i }));
    await waitFor(() => expect(api.resendReportEmail).toHaveBeenCalledWith(42));
    expect(await screen.findByText(/Report email sent to alex\.rivera@netops\.local/i)).toBeInTheDocument();
  });

  it('confirms deletion for completed changes and navigates back to home', async () => {
    vi.mocked(api.getChange).mockResolvedValueOnce(makeDetail({ status: 'completed' }));
    vi.mocked(api.deleteChange).mockResolvedValueOnce(undefined);

    const user = userEvent.setup();
    renderWithRoute();

    expect(await screen.findByText('CHG0042108')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Delete Request/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Confirm Delete/i }));
    await waitFor(() => expect(api.deleteChange).toHaveBeenCalledWith(7));
    expect(await screen.findByText('Changes Home')).toBeInTheDocument();
  });

  it('hides delete button for active changes and renders empty report placeholder', async () => {
    vi.mocked(api.getChange).mockResolvedValueOnce(
      makeDetail({ status: 'pre_captured', reports: [], report_count: 0 })
    );

    renderWithRoute();

    expect(await screen.findByText('CHG0042108')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Delete Request/i })).not.toBeInTheDocument();
    expect(screen.getByText(/No comparison reports generated yet/i)).toBeInTheDocument();
  });

  it('renders not-found fallback when loading fails', async () => {
    vi.mocked(api.getChange).mockRejectedValueOnce(new Error('Change request not found'));
    renderWithRoute();
    expect(await screen.findByText('Change request not found.')).toBeInTheDocument();
  });
});
