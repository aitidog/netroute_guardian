import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../api/client';
import { AdhocComparePage } from '../pages/AdhocComparePage';
import type { ComparisonReport } from '../types';

vi.mock('../api/client', () => ({
  api: {
    runDemoCsvComparison: vi.fn(),
    runAdhocComparison: vi.fn(),
  },
}));

const sampleReport: ComparisonReport = {
  id: 99,
  change_id: null,
  device_id: null,
  device_label: 'uec-abc-prd01',
  before_snapshot_id: 1,
  after_snapshot_id: 2,
  risk_level: 'HIGH',
  email_recipient: null,
  email_status: 'skipped',
  email_error: null,
  email_sent_at: null,
  created_at: '2026-11-29T00:00:00Z',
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
        explanation: 'Priority trigger: Large subnet mask (/14 <= /20) is missing.',
      },
    ],
    normal_entries: [],
    all_entries: [],
    pipeline_stages: [],
  },
};
sampleReport.report_payload.all_entries = sampleReport.report_payload.important_entries;

describe('AdhocComparePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exposes sample CSV downloads and runs the built-in sample CSV demo', async () => {
    vi.mocked(api.runDemoCsvComparison).mockResolvedValueOnce(sampleReport);
    const user = userEvent.setup();

    render(<AdhocComparePage />);

    const beforeLink = screen.getByRole('link', { name: /Download Before CSV/i });
    const afterLink = screen.getByRole('link', { name: /Download After CSV/i });
    expect(beforeLink).toHaveAttribute('href', '/api/v1/sample-data/before');
    expect(afterLink).toHaveAttribute('href', '/api/v1/sample-data/after');

    await user.click(screen.getByRole('button', { name: /Run Sample CSV Demo/i }));
    await waitFor(() => {
      expect(api.runDemoCsvComparison).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText('10.132.0.0/14')).toBeInTheDocument();
  });

  it('validates missing files, uploads before/after files, and surfaces API errors', async () => {
    vi.mocked(api.runAdhocComparison)
      .mockResolvedValueOnce({ ...sampleReport, device_label: 'edge-lab-01' })
      .mockRejectedValueOnce(new Error('Unsupported CSV headers'));

    const user = userEvent.setup();
    const { container } = render(<AdhocComparePage />);

    // Submitting without selecting files shows validation error
    await user.click(screen.getByRole('button', { name: /Compare Uploaded Files/i }));
    expect(
      screen.getByText(/Please select both a before-change file and an after-change file/i)
    ).toBeInTheDocument();
    expect(api.runAdhocComparison).not.toHaveBeenCalled();

    const labelInput = screen.getByPlaceholderText('uec-abc-prd01');
    await user.clear(labelInput);
    await user.type(labelInput, 'edge-lab-01');

    const fileInputs = container.querySelectorAll('input[type="file"]');
    expect(fileInputs).toHaveLength(2);
    const beforeFile = new File(['Subnet/Mask\n10.132.0.0/14\n'], 'before.csv', { type: 'text/csv' });
    const afterFile = new File(['Subnet/Mask\n10.1.0.0/16\n'], 'after.csv', { type: 'text/csv' });
    await user.upload(fileInputs[0] as HTMLInputElement, beforeFile);
    await user.upload(fileInputs[1] as HTMLInputElement, afterFile);

    await user.click(screen.getByRole('button', { name: /Compare Uploaded Files/i }));
    await waitFor(() => {
      expect(api.runAdhocComparison).toHaveBeenCalledWith(beforeFile, afterFile, 'edge-lab-01');
    });
    expect(await screen.findByText('10.132.0.0/14')).toBeInTheDocument();

    // Second submission triggers error banner
    await user.click(screen.getByRole('button', { name: /Compare Uploaded Files/i }));
    expect(await screen.findByText('Unsupported CSV headers')).toBeInTheDocument();
  });
});
