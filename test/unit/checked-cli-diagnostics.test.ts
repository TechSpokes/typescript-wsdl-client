import {verificationPath} from "../helpers/verificationPath.js";
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import path from 'node:path';
import {describe, expect, it} from 'vitest';
import {planCheckedComponents} from '../../src/checkedPlanning.js';
import {formatCheckedCliRefusal} from '../../src/util/checkedCliDiagnostics.js';

function runPipeline(source: string, directory: string, report: string, debug = '', extra: readonly string[] = []) {
  return spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', 'pipeline',
    '--model', 'checked-components-v1', '--wsdl-source', source,
    '--client-dir', path.join(directory, 'generated/client'), '--openapi-file', path.join(directory, 'generated/openapi.json'),
    '--gateway-dir', path.join(directory, 'generated/gateway'), '--gateway-service-name', 'test',
    '--gateway-version-prefix', 'v1', '--checked-report', path.join(directory, report), ...extra],
  {encoding: 'utf8', timeout: 60_000, env: {...process.env, DEBUG: debug}});
}

describe('checked CLI refusals', () => {
  it('refuses a forced planning report that would overwrite generated Worker settings', () => {
    mkdirSync(verificationPath('tmp/conformance/checked-cli'), {recursive: true});
    const directory = mkdtempSync(path.resolve(verificationPath('tmp/conformance/checked-cli/worker-report-')));
    try {
      const app = path.join(directory, 'generated');
      const result = runPipeline('test/fixtures/workers/forecast-service.wsdl', directory, 'generated/worker-settings.json', '',
        ['--gateway-target', 'cloudflare-workers', '--init-app', '--app-dir', app, '--force-checked-files']);
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Checked report and draft files must have separate paths');
      expect(existsSync(app)).toBe(false);
    } finally {rmSync(directory, {recursive: true, force: true});}
  }, 80_000);

  it('explains the Weather ambiguity using real candidates and existing configuration keys', async () => {
    const report = await planCheckedComponents('examples/minimal/weather.wsdl');
    const text = formatCheckedCliRefusal(report);
    expect(text).toContain('Checked generation refused: ambiguous-selection');
    expect(text).toContain('multiple service, port or binding choices');
    expect(text).toContain('--checked-config');
    expect(text).toContain('service, port and selectors');
    expect(text).toContain('Weather / WeatherSoap');
    expect(text).toContain('Legacy mode (--model legacy) has a separate support profile');
  });

  it('retains a real source location and next action without modifying the report', async () => {
    const report = await planCheckedComponents('test/conformance/fixtures/assessment/wsdl-first-missing.wsdl');
    const before = JSON.stringify(report);
    const blocker = report.blockers.find(blocker => blocker.source)!;
    expect(blocker).toBeDefined();
    const text = formatCheckedCliRefusal(report);
    expect(text).toContain(`${blocker.source!.resource}:${blocker.source!.line}:${blocker.source!.column}`);
    expect(text).toContain(blocker.source!.path);
    expect(text).toContain(blocker.action);
    expect(JSON.stringify(report)).toBe(before);
  });

  it('preserves the record-path remedy for mapping ambiguity instead of suggesting service selection', async () => {
    const report = await planCheckedComponents('examples/minimal/weather.wsdl');
    const action = 'Supply recordPath using expanded names to select one declared repeated complex record.';
    const text = formatCheckedCliRefusal({...report, blockers: [{...report.blockers[0]!,
      stage: 'native-preparation', dimension: 'mapping-and-artifact', reason: 'ambiguous-record-path: multiple records',
      pointer: 'checkedComponents.recordProjections[].recordPath', action}]});
    expect(text).toContain(action);
    expect(text).toContain('checkedComponents.recordProjections[].recordPath');
    expect(text).not.toContain('Set service, port and selectors');
  });

  it('names an explicitly requested unsupported operation rather than losing its identity', async () => {
    const namespace = 'urn:checked:forecast';
    const report = await planCheckedComponents('test/conformance/fixtures/assessment/forecast.wsdl', {selectors: [{
      portType: {namespace, local: 'ForecastPortType'}, binding: {namespace, local: 'ForecastBinding'}, operation: 'UnimplementedRequestedOperation',
    }]});
    expect(report.ready).toBe(false);
    expect(formatCheckedCliRefusal(report)).toContain('UnimplementedRequestedOperation');
  });

  it.each([
    ['binding.wsdl', 'missing-service-port', 'The WSDL declares a binding without a service port.', 'Schema qualification has not run'],
    ['service.wsdl', 'whole-source-qualification:native-construction-unestablished',
      'Schema: XSD 1.0 cos-nonambig for {urn:checked:planner-diagnostics:types}ExtensionData', 'at resource-3:6:'],
  ])('reports the checked refusal for %s consistently across CLI and API', async (fixture, reason, diagnostic, context) => {
    const source = path.resolve('test/conformance/fixtures/assessment/checked-planner-diagnostics', fixture);
    mkdirSync(verificationPath('tmp/conformance/checked-cli'), {recursive: true});
    const directory = mkdtempSync(path.resolve(verificationPath('tmp/conformance/checked-cli/source-refusal-')));
    try {
      const result = runPipeline(source, directory, 'plan.json');
      expect(result.error).toBeUndefined();
      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(diagnostic);
      expect(result.stderr).toContain(context);
      expect(result.stderr).not.toContain('Set service, port and selectors');
      expect(result.stderr).not.toContain(path.dirname(source));
      const report = JSON.parse(readFileSync(path.join(directory, 'plan.json'), 'utf8'));
      expect(report).toEqual(await planCheckedComponents(source));
      expect(report.blockers).toMatchObject([{reason}]);
      expect(existsSync(path.join(directory, 'generated'))).toBe(false);
    } finally {rmSync(directory, {recursive: true, force: true});}
  }, 80_000);

  it('keeps structured reports and nonzero exits while requiring DEBUG for the raw error', async () => {
    mkdirSync(verificationPath('tmp/conformance/checked-cli'), {recursive: true});
    const directory = mkdtempSync(path.resolve(verificationPath('tmp/conformance/checked-cli/refusal-')));
    try {
      const source = 'examples/minimal/weather.wsdl';
      const normal = runPipeline(source, directory, 'normal.json');
      const debug = runPipeline(source, directory, 'debug.json', 'wsdl-tsc');
      expect(normal.error).toBeUndefined();
      expect(debug.error).toBeUndefined();
      expect(normal.status).toBe(1);
      expect(debug.status).toBe(1);
      expect(normal.stdout).toBe('');
      expect(normal.stderr).toContain('Checked generation refused: ambiguous-selection');
      expect(normal.stderr).not.toContain('CheckedPlanningError');
      expect(normal.stderr).not.toContain('    at ');
      expect(debug.stderr).toContain('CheckedPlanningError');
      const bytes = readFileSync(path.join(directory, 'normal.json'), 'utf8');
      expect(bytes).toBe(readFileSync(path.join(directory, 'debug.json'), 'utf8'));
      expect(JSON.parse(bytes)).toEqual(await planCheckedComponents(source));
      expect(existsSync(path.join(directory, 'generated'))).toBe(false);
    } finally {rmSync(directory, {recursive: true, force: true});}
  }, 150_000);
});
