import { api } from '../api/client';

describe('api client', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockJsonResponse(data: unknown, status = 200) {
    return Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(data),
    });
  }

  it('calls REST endpoints with expected methods, paths, and payloads', async () => {
    fetchMock.mockImplementation(() => mockJsonResponse({ ok: true }));

    await api.listChanges();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/changes', undefined);

    await api.getChange(5);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/changes/5', undefined);

    await api.syncChanges();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/changes/sync', { method: 'POST' });

    await api.triggerPreCapture(5);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/changes/5/trigger-pre-capture', {
      method: 'POST',
    });

    await api.triggerPostCapture(5);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/changes/5/trigger-post-capture', {
      method: 'POST',
    });

    await api.getReportEmailPreview(9);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/reports/9/email-preview', undefined);

    await api.resendReportEmail(9);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/reports/9/resend-email', {
      method: 'POST',
    });

    await api.resendReportEmail(9, 'ops+1@example.com');
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/reports/9/resend-email?recipient_email=ops%2B1%40example.com',
      { method: 'POST' }
    );

    await api.runDemoCsvComparison();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/comparisons/demo-csv', { method: 'POST' });

    await api.listImportantRoutes();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/important-routes', undefined);

    await api.createImportantRoute({ prefix: '10.1.0.0/16', description: 'core', enabled: true });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/important-routes',
      expect.objectContaining({ method: 'POST' })
    );

    await api.updateImportantRoute(3, { enabled: false });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/important-routes/3',
      expect.objectContaining({ method: 'PUT' })
    );

    await api.summarizeDevice('uec-abc-prd01', true);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/route-summary/device',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ query: 'uec-abc-prd01', include_supernet_suggestions: true }),
      })
    );

    await api.summarizeText('10.1.0.0/16\n', 'manual', false);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/route-summary/text',
      expect.objectContaining({ method: 'POST' })
    );

    await api.summarizeDemoCsv(true);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/route-summary/demo-csv?include_supernet_suggestions=true',
      { method: 'POST' }
    );

    await api.listDevices();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/devices', undefined);

    await api.listMockSnowChanges();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/mock-servicenow/changes', undefined);

    await api.createMockSnowChange({
      title: 'Test',
      description: 'Desc',
      scheduled_start: '2026-11-29T00:00:00Z',
      engineer_name: 'Alex',
      engineer_email: 'alex@example.com',
      ci_device_ids: [1],
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/mock-servicenow/changes',
      expect.objectContaining({ method: 'POST' })
    );

    await api.updateMockSnowChange(4, { state: 'cancelled' });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/mock-servicenow/changes/4',
      expect.objectContaining({ method: 'PUT' })
    );

    await api.getSettings();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/settings', undefined);

    await api.updateSettings({ large_prefix_threshold: 19 });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/settings',
      expect.objectContaining({ method: 'PUT' })
    );

    await api.getSchedulerStatus();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/scheduler/status', undefined);

    await api.dispatchSchedulerNow();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/scheduler/dispatch-now', {
      method: 'POST',
    });
  });

  it('sends multipart FormData for file uploads and returns undefined for 204 responses', async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 204, json: () => Promise.resolve(null) });
    const delRes = await api.deleteChange(12);
    expect(delRes).toBeUndefined();
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/changes/12', { method: 'DELETE' });

    fetchMock.mockResolvedValueOnce({ ok: true, status: 204, json: () => Promise.resolve(null) });
    await api.deleteImportantRoute(8);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/v1/important-routes/8', {
      method: 'DELETE',
    });

    const f1 = new File(['a'], 'before.csv', { type: 'text/csv' });
    const f2 = new File(['b'], 'after.csv', { type: 'text/csv' });
    fetchMock.mockImplementation(() => mockJsonResponse({ id: 1 }));

    await api.runAdhocComparison(f1, f2, 'uec-01');
    const [, adhocInit] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
    expect(adhocInit.method).toBe('POST');
    expect(adhocInit.body).toBeInstanceOf(FormData);
    expect((adhocInit.body as FormData).get('device_label')).toBe('uec-01');

    await api.summarizeFile(f2, true);
    const [, sumInit] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
    expect(sumInit.method).toBe('POST');
    expect(sumInit.body).toBeInstanceOf(FormData);
    expect((sumInit.body as FormData).get('include_supernet_suggestions')).toBe('true');
  });

  it('extracts string detail, FastAPI validation array detail, and non-JSON error fallbacks', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ detail: 'Prefix already exists' }),
    });
    await expect(api.listChanges()).rejects.toThrow('Prefix already exists');

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: () => Promise.resolve({ detail: [{ msg: 'Invalid CIDR prefix' }] }),
    });
    await expect(api.listChanges()).rejects.toThrow('Invalid CIDR prefix');

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: () => Promise.reject(new Error('not json')),
    });
    await expect(api.listChanges()).rejects.toThrow('Request failed (502)');
  });
});
