#!/usr/bin/env node
// noinspection RequiredAttributes,XmlDeprecatedElement,HtmlDeprecatedTag

/**
 * CLI Entry Point for TypeScript WSDL Client Generator
 *
 * This file implements the command-line interface for the wsdl-tsc tool, which generates
 * fully-typed TypeScript SOAP clients from WSDL/XSD schemas. The CLI supports subcommands for
 * client generation, OpenAPI generation, full pipeline, and gateway generation. The bare
 * invocation (no subcommand) is kept for backward compatibility and behaves like the client
 * command with legacy flags.
 */
import {assessSchemaSource, serializeAssessmentReport, assessmentExitCode} from "./compiler/checkedAssessment.js";
import {inspectCheckedResponse} from './checkedResponseInspection.js';
import {readBoundedFile} from './util/readBoundedFile.js';
import {checkedAppReservedNames, generateCheckedClient, generateCheckedOpenAPI, generateCheckedGateway, scaffoldCheckedApp, parseCheckedComponentChoices} from './checkedPipeline.js';
import type {CheckedComponentOptions, CheckedInventory, CheckedOpenAPIOptions, CheckedOpenAPIResult} from './checkedPipeline.js';
import {checkedArtifactLocation, checkedPathContains} from './generation/checkedArtifactFiles.js';
import {assertStandaloneReportDestination, writeStandaloneCheckedDiagnostic, type CheckedDiagnosticKind} from './generation/checkedDiagnosticFiles.js';
import {CheckedPlanningError, prepareCheckedComponentPlan, writeCheckedPlanningFile} from './checkedPlanning.js';
import type {CheckedComponentPlan} from './checkedPlanning.js';
import yargs from "yargs/yargs";
import {hideBin} from "yargs/helpers";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {resolveResourceUri} from "./loader/schemaResources.js";

import {loadWsdl} from "./loader/wsdlLoader.js";
import {compileCatalog} from "./compiler/schemaCompiler.js";
import {generateTypes} from "./client/generateTypes.js";
import {generateUtils} from "./client/generateUtils.js";
import {generateCatalog} from "./compiler/generateCatalog.js";
import {readLegacyCatalogFile, CatalogError} from "./compiler/semanticCatalog.js";
import {generateClient} from "./client/generateClient.js";
import {generateOperations} from "./client/generateOperations.js";
import {generateOpenAPI} from "./openapi/generateOpenAPI.js";
import {runGenerationPipeline} from "./pipeline.js";
import {resolveCompilerOptions} from "./config.js";
import {
  emitClientArtifacts,
  handleCLIError,
  parseServers,
  parseStatusCodes,
  reportCompilationStats,
  reportOpenApiSuccess,
  success,
  validateGatewayRequirements,
} from "./util/cli.js";
import {buildCompilerOptionsFromArgv, buildOpenApiOptionsFromArgv} from "./util/builder.js";
import {loadStreamConfigFile, StreamConfigError, type StreamConfig} from "./util/streamConfig.js";

/**
 * Load and parse a stream-config file, or call the shared CLI error handler
 * (which prints the structured message and exits). Returns `undefined` when
 * `filePath` is falsy so callers can chain with `argv["stream-config"]`.
 */
function loadStreamConfigOrExit(filePath: string | undefined): StreamConfig | undefined {
  if (!filePath) return undefined;
  try {
    return loadStreamConfigFile(filePath);
  } catch (err) {
    if (err instanceof StreamConfigError) {
      handleCLIError(err);
    }
    throw err;
  }
}

const checkedPlanningOptions = {
  'checked-config': {type: 'string', desc: 'Optional component choices, stream selections, qualification scope or metadata permissions and snapshots'},
  'checked-report': {type: 'string', desc: 'Write checked component readiness or refusal as JSON'},
  'checked-draft': {type: 'string', desc: 'Write an available missing-schema recovery draft'},
  'force-checked-files': {type: 'boolean', default: false, desc: 'Replace requested checked report or draft files'},
} as const;

const gatewayTargetOption = {type: 'string', choices: ['fastify', 'cloudflare-workers'] as const, desc: 'Gateway host target (default: fastify)'} as const;
const standaloneModelOption = {type: 'string', choices: ['legacy', 'checked-components-v1'], default: 'legacy',
  desc: 'Generation model; checked stages qualify the original WSDL'} as const;
const checkedRouteOptions = {
  'gateway-service-name': {type: 'string', desc: 'Checked route service segment'},
  'gateway-version-prefix': {type: 'string', desc: 'Checked route version segment'},
} as const;

async function runCheckedGenerationCommand(argv: {'wsdl-source': string; 'checked-config'?: string;
  'checked-report'?: string; 'checked-draft'?: string; 'force-checked-files'?: boolean},
  generate: (choices: Partial<CheckedComponentOptions>) => Promise<{checked?: CheckedInventory; planning?: CheckedComponentPlan}>,
  validatePlanPaths?: () => void,
  writeDiagnostic: (file: string, value: unknown, force: boolean | undefined, kind: CheckedDiagnosticKind) => void = writeCheckedPlanningFile): Promise<never> {
  const supplied: unknown = argv['checked-config'] ? JSON.parse(fs.readFileSync(argv['checked-config'], 'utf8')) : {};
  const writePlan = (report: CheckedComponentPlan) => {
    validatePlanPaths?.();
    if (argv['checked-report']) writeDiagnostic(argv['checked-report'], report, argv['force-checked-files'], 'report');
    if (argv['checked-draft'] && report.resolution) writeDiagnostic(argv['checked-draft'], report.resolution.configuration, argv['force-checked-files'], 'draft');
  };
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.on('SIGINT', cancel);
  let exitCode = 0;
  try {
    if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied)) {
      throw new CheckedPlanningError((await prepareCheckedComponentPlan(argv['wsdl-source'], supplied)).report);
    }
    const result = await generate({...supplied, signal: controller.signal});
    if (result.planning) writePlan(result.planning);
    console.log(JSON.stringify(result.checked, null, 2));
    await new Promise<void>(resolve => {process.stdout.write('', () => resolve());});
  } catch (error) {
    if (!(error instanceof CheckedPlanningError)) throw error;
    writePlan(error.report);
    if (process.env.DEBUG?.split(/[\s,]+/).includes('wsdl-tsc')) console.error(error);
    else {
      const {formatCheckedCliRefusal} = await import('./util/checkedCliDiagnostics.js');
      console.error(formatCheckedCliRefusal(error.report));
    }
    // @why Drain diagnostic writes before the CLI's explicit exit, including piped DEBUG reports.
    await new Promise<void>(resolve => {process.stderr.write('', () => resolve());});
    exitCode = 1;
  } finally {process.off('SIGINT', cancel);}
  process.exit(exitCode);
}

type CheckedHttpArguments = Partial<Record<'wsdl-source' | 'checked-config' | 'checked-report' | 'checked-draft'
  | 'gateway-version-prefix' | 'gateway-service-name' | 'client-dir' | 'gateway-dir' | 'app-dir' | 'test-dir', string>> & {
  'openapi-file': string; 'force-checked-files'?: boolean; 'gateway-target'?: 'fastify' | 'cloudflare-workers';
};

function assertCheckedDiagnosticPaths(argv: Partial<CheckedHttpArguments>, wsdl: string): void {
  const diagnostics = [argv['checked-report'], argv['checked-draft']].filter((file): file is string => !!file);
  if (!diagnostics.length) return;
  const uri = new URL(resolveResourceUri(wsdl));
  const appDir = argv['app-dir'];
  const protectedPaths = [argv['openapi-file'], argv['client-dir'], argv['gateway-dir'], argv['test-dir'], argv['checked-config'],
    ...(uri.protocol === 'file:' ? [fileURLToPath(uri)] : []),
    ...(appDir ? checkedAppReservedNames(argv['gateway-target']).map(name => path.join(appDir, name)) : [])]
    .filter((file): file is string => !!file).map(checkedArtifactLocation);
  for (const file of diagnostics) {
    const location = checkedArtifactLocation(file);
    if (protectedPaths.some(protectedPath => checkedPathContains(protectedPath, location))) {
      handleCLIError('Checked report and draft files must have separate paths outside the source, artifact and scaffold locations');
    }
    protectedPaths.push(location);
  }
}

async function runCheckedStandaloneHttp(argv: CheckedHttpArguments, extras: readonly string[],
  generate: (options: CheckedOpenAPIOptions) => Promise<CheckedOpenAPIResult>): Promise<never> {
  const allowed = new Set(['model', 'wsdl-source', 'openapi-file', ...Object.keys(checkedPlanningOptions),
    ...Object.keys(checkedRouteOptions), ...extras]);
  for (const arg of rawArgs.slice(1).filter(value => value.startsWith('-'))) {
    const flag = arg.split('=')[0]!;
    if (!flag.startsWith('--') || !allowed.has(flag.slice(2))) {
      const guidance = flag === '--catalog-file' ? '. Regenerate from --wsdl-source with the original WSDL and its imports' : '';
      handleCLIError(`Unsupported checked model option: ${flag}${guidance}`);
    }
  }
  const wsdl = argv['wsdl-source'], versionSlug = argv['gateway-version-prefix'], serviceSlug = argv['gateway-service-name'];
  if (!wsdl) handleCLIError('checked-components-v1 requires --wsdl-source with the original WSDL and its imports');
  if (!versionSlug || !serviceSlug) handleCLIError('Checked HTTP stages require --gateway-version-prefix and --gateway-service-name');
  const validatePlanPaths = () => assertCheckedDiagnosticPaths(argv, wsdl);
  validatePlanPaths();
  if (argv['force-checked-files'] && argv['checked-report']) assertStandaloneReportDestination(argv['checked-report']);
  return runCheckedGenerationCommand({...argv, 'wsdl-source': wsdl}, checkedComponents =>
    generate({wsdl, checkedComponents, openapiFile: argv['openapi-file'], versionSlug, serviceSlug}), validatePlanPaths, writeStandaloneCheckedDiagnostic);
}

function rejectCheckedPlanningOptions(argv: Omit<CheckedHttpArguments, 'openapi-file'>): void {
  if (argv['checked-config'] || argv['checked-report'] || argv['checked-draft'] || argv['force-checked-files']) {
    handleCLIError('Checked configuration and planning files require --model checked-components-v1');
  }
}

// Process command line arguments, removing the first two elements (node executable and script path)
const rawArgs = hideBin(process.argv);
const explicitOption = (name: string) => rawArgs.some(argument => argument === '--' + name || argument.startsWith('--' + name + '='));
const hasServicesConfig = rawArgs.some(argument => argument === "--services-config" || argument.startsWith("--services-config="));

// Available commands
const COMMANDS = ["compile", "client", "openapi", "gateway", "app", "pipeline", "assess", "inspect-response"] as const;

// ---------------------------------------------------------------------------
// Show help if no subcommand provided
// ---------------------------------------------------------------------------

if (!rawArgs[0] || !COMMANDS.includes(rawArgs[0] as any)) {
  await yargs(rawArgs)
    .version(false)
    .scriptName("wsdl-tsc")
    .usage("$0 <command> [options]")
    .command("assess", "Assess narrow direct-schema obligations; component readiness uses pipeline --checked-report")
    .command('inspect-response', 'Inspect a captured SOAP response offline against a checked contract')
    .command("compile", "Compile WSDL to catalog.json")
    .command("client", "Generate TypeScript SOAP client from WSDL or a legacy catalog")
    .command("openapi", "Generate OpenAPI specification from WSDL or catalog")
    .command("gateway", "Generate Fastify gateway from OpenAPI specification")
    .command("app", "Generate runnable Fastify application from client + gateway + OpenAPI")
    .command("pipeline", "Run full generation pipeline (client + OpenAPI + gateway)")
    .demandCommand(1, `Please specify a command: ${COMMANDS.join(", ")}`)
    .strict()
    .help()
    .parse();
  process.exit(1);
}

// Assessment is deliberately independent of every generation command.
if (rawArgs[0] === 'inspect-response') {
  const argv = await yargs(rawArgs.slice(1)).version(false).scriptName('wsdl-tsc inspect-response')
    .fail(() => {console.error('Invalid inspection arguments; use inspect-response --help'); process.exit(2);})
    .option('wsdl-source', {type: 'string', demandOption: true})
    .option('checked-config', {type: 'string', demandOption: true})
    .option('operation', {type: 'string', demandOption: true})
    .option('response-file', {type: 'string', demandOption: true})
    .option('response-metadata', {type: 'string'})
    .option('report', {type: 'string', demandOption: true})
    .option('corrections-draft', {type: 'string'})
    .strict().help().parse();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.on('SIGINT', cancel);
  try {
    const choices = parseCheckedComponentChoices(JSON.parse(readBoundedFile(argv['checked-config']).toString('utf8')));
    const selectors = choices.selectors?.filter(selector => selector.operation === argv.operation) ?? [];
    if (selectors.length !== 1) {
      console.error('Set checked-config selectors to exactly one matching operation; narrow the binding when operation names collide');
      throw new TypeError('Ambiguous or missing inspection selector');
    }
    const metadata: unknown = argv['response-metadata'] ? JSON.parse(readBoundedFile(argv['response-metadata']).toString('utf8')) : undefined;
    if (metadata !== undefined && (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)
      || Object.keys(metadata).some(key => !['status', 'contentType', 'contentEncoding'].includes(key))
      || !('status' in metadata) || !Number.isInteger(metadata.status) || Number(metadata.status) < 100 || Number(metadata.status) > 599
      || !('contentType' in metadata) || typeof metadata.contentType !== 'string'
      || ('contentEncoding' in metadata && typeof metadata.contentEncoding !== 'string'))) throw new TypeError('Invalid response metadata');
    const report = await inspectCheckedResponse(argv['wsdl-source'], {checkedComponents: choices, selector: selectors[0]!,
      responseBytes: readBoundedFile(argv['response-file']), signal: controller.signal,
      includeCorrectionDraft: argv['corrections-draft'] !== undefined,
      ...(metadata === undefined ? {} : {responseMetadata: metadata as {status: number; contentType: string; contentEncoding?: string}})});
    // @why Exact local source pins belong only in the explicitly requested draft artifact.
    const {correctionDraft, ...diagnostics} = report;
    writeCheckedPlanningFile(argv.report, diagnostics, false);
    if (argv['corrections-draft'] && correctionDraft) writeCheckedPlanningFile(argv['corrections-draft'], correctionDraft, false);
    console.error(`Response inspection: ${report.kind}; see the report for assessment scope`);
    process.exitCode = report.kind === 'conforming' ? 0 : 1;
  } catch {
    console.error('Inspection invocation or file operation failed; verify configuration, input capacities and exclusive output paths');
    process.exitCode = 2;
  } finally {process.off('SIGINT', cancel);}
}

if (rawArgs[0] === "assess") {
  const argv = await yargs(rawArgs.slice(1)).version(false).scriptName("wsdl-tsc assess")
    .option("wsdl-source", {type: "string", demandOption: true, desc: "Authorized local WSDL/XSD source"})
    .option("report", {type: "string", demandOption: true, desc: "Diagnostic JSON report path"})
    .option("schema-root", {type: "array", string: true, desc: "Authorized schema root; defaults to source directory"})
    .option("schema-origin", {type: "array", string: true, desc: "Explicitly authorized HTTP(S) origin"})
    .option("assessment-max-work", {type: "number", desc: "Inclusive shared request work limit"})
    .option("assessment-max-nodes", {type: "number", desc: "Inclusive shared request node limit"})
    .strict().help().parse();
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.on("SIGINT", cancel);
  try {
    const source = argv["wsdl-source"];
    let localFile: string | undefined;
    try {
      const uri = resolveResourceUri(source);
      localFile = uri.startsWith("file:") ? fileURLToPath(uri) : undefined;
    } catch {
      // Root inference grants nothing on failure; the API still publishes its loading diagnostic.
    }
    const report = await assessSchemaSource(source, {signal: controller.signal, loading: {policy: {
      fileRoots: argv["schema-root"] ?? (localFile ? [path.dirname(localFile)] : []),
      allowedOrigins: argv["schema-origin"] ?? [],
    }}, limits: {maxWork: argv["assessment-max-work"], maxNodes: argv["assessment-max-nodes"]}});
    fs.writeFileSync(argv.report, serializeAssessmentReport(report), {encoding: "utf8"});
    console.error(`Schema: ${report.schema}; correspondence: ${report.correspondence}; execution: ${report.execution}; generation: not admitted`);
    process.exitCode = assessmentExitCode(report);
  } catch {
    console.error("Assessment or report publication failed; source details redacted");
    process.exitCode = 1;
  } finally {process.off("SIGINT", cancel);}
}

// ---------------------------------------------------------------------------
// Compile subcommand - Parse WSDL and generate catalog
// ---------------------------------------------------------------------------

if (rawArgs[0] === "compile") {
  const compileArgv = await yargs(rawArgs.slice(1))
    .version(false)
    .scriptName("wsdl-tsc compile")
    .usage("$0 --wsdl-source <file|url> --catalog-file <path> [options]")
    .option("wsdl-source", {type: "string", demandOption: true, desc: "Path or URL to the WSDL"})
    .option("catalog-file", {type: "string", demandOption: true, desc: "Output path for catalog.json"})
    // Compiler flags
    .option("import-extensions", {
      type: "string",
      choices: ["js", "ts", "bare"],
      default: "js",
      desc: "Intra-generated import specifiers: 'js', 'ts', or 'bare'.",
    })
    .option("client-attributes-key", {type: "string", default: "$attributes"})
    .option("client-class-name", {type: "string"})
    .option("client-int64-as", {type: "string", choices: ["string", "number", "bigint"], default: "string"})
    .option("client-bigint-as", {type: "string", choices: ["string", "number"], default: "string"})
    .option("client-decimal-as", {type: "string", choices: ["string", "number"], default: "string"})
    .option("client-date-as", {type: "string", choices: ["string", "Date"], default: "string"})
    .option("client-choice-mode", {type: "string", choices: ["all-optional", "union"], default: "all-optional"})
    .option("client-fail-on-unresolved", {type: "boolean", default: false})
    .option("client-nillable-as-optional", {type: "boolean", default: false})
    .option("stream-config", {type: "string", desc: "Path to a stream configuration JSON file (ADR-002)."})
    .strict()
    .help()
    .parse();

  const catalogOut = path.resolve(String(compileArgv["catalog-file"]));

  // Load WSDL
  const wsdlCatalog = await loadWsdl(String(compileArgv["wsdl-source"]));

  // Build compiler options using shared resolver and builder
  const compilerOptions = resolveCompilerOptions(
    {
      ...buildCompilerOptionsFromArgv(compileArgv),
      catalog: true, // Always emit catalog for compile subcommand
    },
    {
      wsdl: String(compileArgv["wsdl-source"]),
      out: path.dirname(catalogOut),
    }
  );

  const streamConfig = compileArgv["stream-config"]
    ? loadStreamConfigOrExit(String(compileArgv["stream-config"]))
    : undefined;
  const compiled = compileCatalog(wsdlCatalog, compilerOptions, streamConfig);

  if (streamConfig) {
    const {applyShapeCatalogs} = await import("./compiler/shapeResolver.js");
    const shapeBaseDir = compileArgv["stream-config"]
      ? path.dirname(path.resolve(String(compileArgv["stream-config"])))
      : path.dirname(path.resolve(String(compileArgv["wsdl-source"])));
    await applyShapeCatalogs(compiled, streamConfig, {baseDir: shapeBaseDir});
  }

  // Report compilation statistics
  reportCompilationStats(wsdlCatalog, compiled);

  // Ensure output directory exists
  fs.mkdirSync(path.dirname(catalogOut), {recursive: true});

  // Emit catalog
  generateCatalog(catalogOut, compiled);

  success(`Compiled catalog written to ${catalogOut}`);
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Client generation subcommand
// ---------------------------------------------------------------------------

if (rawArgs[0] === "client") {
  const clientArgv = await yargs(rawArgs.slice(1))
    .version(false)
    .scriptName("wsdl-tsc client")
    .usage("$0 [--wsdl-source <file|url> | --catalog-file <file>] --client-dir <dir> [--catalog-file <path>] [options]")
    .option('model', {type: 'string', choices: ['legacy', 'checked-components-v1'], default: 'legacy', desc: 'Generation model; checked clients require original WSDL'})
    .options(checkedPlanningOptions)
    .option("wsdl-source", {
      type: "string",
      desc: "Path or URL to the WSDL"
    })
    .option("catalog-file", {
      type: "string",
      desc: "Legacy catalog input or WSDL compilation output (default: {client-dir}/catalog.json)"
    })
    .option("client-dir", {
      type: "string",
      demandOption: true,
      desc: "Directory for the generated client and its artifacts"
    })
    // Compiler flags
    .option("import-extensions", {
      type: "string",
      choices: ["js", "ts", "bare"],
      default: "js",
      desc: "Intra-generated import specifiers: 'js', 'ts', or 'bare'.",
    })
    .option("client-attributes-key", {type: "string", default: "$attributes"})
    .option("client-class-name", {type: "string"})
    .option("client-int64-as", {type: "string", choices: ["string", "number", "bigint"], default: "string"})
    .option("client-bigint-as", {type: "string", choices: ["string", "number"], default: "string"})
    .option("client-decimal-as", {type: "string", choices: ["string", "number"], default: "string"})
    .option("client-date-as", {type: "string", choices: ["string", "Date"], default: "string"})
    .option("client-choice-mode", {type: "string", choices: ["all-optional", "union"], default: "all-optional"})
    .option("client-fail-on-unresolved", {type: "boolean", default: false})
    .option("client-nillable-as-optional", {type: "boolean", default: false})
    .option("stream-config", {type: "string", desc: "Path to a stream configuration JSON file (ADR-002). Only applied when compiling from WSDL."})
    .strict()
    .help()
    .parse();

  if (clientArgv.model === 'checked-components-v1') {
    const allowed = new Set(['--model', '--wsdl-source', '--client-dir', ...Object.keys(checkedPlanningOptions).map(key => '--' + key)]);
    for (const arg of rawArgs.slice(1).filter(value => value.startsWith('-'))) {
      const flag = arg.split('=')[0]!;
      if (!allowed.has(flag)) handleCLIError(`Unsupported checked model option: ${flag}`);
    }
    const wsdl = clientArgv['wsdl-source'];
    if (!wsdl) handleCLIError('checked-components-v1 requires --wsdl-source with the original WSDL and its imports');
    await runCheckedGenerationCommand({...clientArgv, 'wsdl-source': wsdl}, checkedComponents =>
      generateCheckedClient({wsdl, clientOutDir: clientArgv['client-dir'], checkedComponents}));
  }
  if (clientArgv['checked-config'] || clientArgv['checked-report'] || clientArgv['checked-draft'] || clientArgv['force-checked-files']) {
    handleCLIError('Checked configuration and planning files require --model checked-components-v1');
  }

  const hasWsdl = !!clientArgv["wsdl-source"];
  const hasCatalog = !!clientArgv["catalog-file"];

  if (!hasWsdl && !hasCatalog) {
    handleCLIError("either --wsdl-source or --catalog-file must be provided for client generation");
  }

  const clientOutDir = path.resolve(String(clientArgv["client-dir"]));

  let compiled: any;
  let catalogOutPath: string | undefined;

  // Determine if catalog-file is input or output based on wsdl-source presence
  if (hasWsdl && !hasCatalog) {
    // WSDL provided, no catalog-file: default catalog output to client-dir/catalog.json
    catalogOutPath = path.join(clientOutDir, "catalog.json");
  } else if (hasWsdl && hasCatalog) {
    // Both provided: catalog-file is output path
    catalogOutPath = path.resolve(String(clientArgv["catalog-file"]));
  } else {
    // Only catalog-file provided: it's an input, load it
    const catalogPath = path.resolve(String(clientArgv["catalog-file"]));
    compiled = readLegacyCatalogFile(catalogPath);
    success(`Loaded catalog from ${catalogPath}`);
  }

  // If we need to compile from WSDL
  if (hasWsdl) {
    const wsdlCatalog = await loadWsdl(String(clientArgv["wsdl-source"]));

    // Build compiler options using shared resolver and builder
    const compilerOptions = resolveCompilerOptions(
      {
        ...buildCompilerOptionsFromArgv(clientArgv),
        catalog: true, // Always generate catalog when compiling from WSDL
      },
      {
        wsdl: String(clientArgv["wsdl-source"]),
        out: clientOutDir,
      }
    );

    const clientStreamConfig = loadStreamConfigOrExit(clientArgv["stream-config"] as string | undefined);
    compiled = compileCatalog(wsdlCatalog, compilerOptions, clientStreamConfig);

    if (clientStreamConfig) {
      const {applyShapeCatalogs} = await import("./compiler/shapeResolver.js");
      const shapeBaseDir = clientArgv["stream-config"]
        ? path.dirname(path.resolve(String(clientArgv["stream-config"])))
        : path.dirname(path.resolve(String(clientArgv["wsdl-source"])));
      await applyShapeCatalogs(compiled, clientStreamConfig, {baseDir: shapeBaseDir});
    }

    // Report compilation statistics
    reportCompilationStats(wsdlCatalog, compiled);

    // Emit catalog
    fs.mkdirSync(path.dirname(catalogOutPath!), {recursive: true});
    generateCatalog(catalogOutPath!, compiled);
    success(`Compiled catalog written to ${catalogOutPath}`);
  }

  // Emit client artifacts (excluding catalog since we already emitted it above if needed)
  emitClientArtifacts(clientOutDir, compiled, generateClient, generateTypes, generateUtils, generateOperations);
  process.exit(0);
}

/**
 * Command handler for "openapi" subcommand
 *
 * This branch handles the OpenAPI generation mode, which creates OpenAPI 3.1 specifications
 * from either a direct WSDL source or a pre-compiled catalog.json file.
 */
if (rawArgs[0] === "openapi") {
  const openapiArgv = await yargs(rawArgs.slice(1))
    .version(false)
    .scriptName("wsdl-tsc openapi")
    .usage("$0 [--wsdl-source <file|url> | --catalog-file <file>] --openapi-file <path> [options]")
    .option('model', standaloneModelOption)
    .options(checkedPlanningOptions)
    .options(checkedRouteOptions)
    .option("wsdl-source", {type: "string", desc: "Path or URL to the WSDL (exclusive with --catalog-file)"})
    .option("catalog-file", {type: "string", desc: "Existing catalog input (default: {openapi-file-dir}/catalog.json when --wsdl-source is omitted)"})
    .option("openapi-file", {type: "string", demandOption: true, desc: "Output file or base path for OpenAPI"})
    .option("openapi-format", {
      type: "string",
      choices: ["json", "yaml", "both"],
      desc: "Output format: json|yaml|both (default json)"
    })
    .option("openapi-title", {type: "string", desc: "API title (defaults to derived service name)"})
    .option("openapi-version-tag", {
      type: "string",
      desc: "API version tag for info.version (e.g. 1.0.2; default 0.0.0)"
    })
    .option("openapi-servers", {type: "string", desc: "Comma-separated server URLs"})
    .option("openapi-base-path", {
      type: "string",
      desc: "Base path prefix added before operation segments (e.g. /v1/soap)"
    })
    .option("openapi-path-style", {
      type: "string",
      choices: ["kebab", "asis", "lower"],
      default: "kebab",
      desc: "Path segment style applied to operation names"
    })
    .option("openapi-default-method", {
      type: "string",
      choices: ["post", "get", "put", "patch", "delete"],
      default: "post",
      desc: "Default HTTP method for all operations (can be overridden via --openapi-ops-file)"
    })
    .option("openapi-security-config-file", {
      type: "string",
      desc: "Path to security.json configuration",
      alias: "openapi-security-file",
    })
    .option("openapi-tags-file", {type: "string", desc: "Path to tags.json mapping operation name -> tag"})
    .option("openapi-ops-file", {
      type: "string",
      desc: "Path to ops.json per-operation overrides (method, deprecated, summary, description)"
    })
    .option("openapi-closed-schemas", {
      type: "boolean",
      default: false,
      desc: "Emit additionalProperties:false for object schemas"
    })
    .option("openapi-flatten-array-wrappers", {
      type: "boolean",
      default: true,
      desc: "Flatten ArrayOf* wrapper types to plain arrays in schemas (default: true)"
    })
    .option("openapi-prune-unused-schemas", {
      type: "boolean",
      default: false,
      desc: "Emit only schemas reachable from operations"
    })
    .option("openapi-tag-style", {
      type: "string",
      choices: ["default", "first", "service"],
      default: "default",
      desc: "Heuristic for inferring tags when no map is provided"
    })
    .option("openapi-envelope-namespace", {
      type: "string",
      desc: "Override the standard response envelope base name segment"
    })
    .option("openapi-error-namespace", {
      type: "string",
      desc: "Override the standard error object schema name segment"
    })
    .strict()
    .help()
    .parse();

  if (openapiArgv.model === 'checked-components-v1') {
    if (openapiArgv['openapi-format'] && openapiArgv['openapi-format'] !== 'json') handleCLIError('checked-components-v1 emits JSON OpenAPI only');
    await runCheckedStandaloneHttp(openapiArgv, ['openapi-format'], generateCheckedOpenAPI);
  }
  rejectCheckedPlanningOptions(openapiArgv);
  if (openapiArgv['gateway-version-prefix'] || openapiArgv['gateway-service-name']) handleCLIError('Checked route segments require --model checked-components-v1');

  // Resolve format
  const format = (openapiArgv["openapi-format"] as "json" | "yaml" | "both") ?? "json";

  // Default to {openapi-file-dir}/catalog.json if neither wsdl-source nor catalog-file provided
  if (!openapiArgv["wsdl-source"] && !openapiArgv["catalog-file"]) {
    const openapiFileArg = String(openapiArgv["openapi-file"]);
    const openapiDir = path.dirname(path.resolve(openapiFileArg));
    openapiArgv["catalog-file"] = path.join(openapiDir, "catalog.json");
  }

  if (openapiArgv["wsdl-source"] && openapiArgv["catalog-file"]) {
    handleCLIError("provide only one of --wsdl-source or --catalog-file, not both");
  }

  const servers = parseServers(openapiArgv["openapi-servers"] as string | undefined);
  const outBase = path.resolve(String(openapiArgv["openapi-file"]));

  const openApiOptions = buildOpenApiOptionsFromArgv(openapiArgv, format, servers);

  const result = await generateOpenAPI({
    ...openApiOptions,
    catalogFile: openapiArgv["catalog-file"] as string | undefined,
    outFile: outBase,
    wsdl: openapiArgv["wsdl-source"] as string | undefined,
  });

  // Report success
  reportOpenApiSuccess(result);
  process.exit(0);
}

/**
 * Command handler for "gateway" subcommand
 *
 * This branch handles the Fastify gateway generation mode, which creates production-ready
 * Fastify route scaffolding and JSON Schema validation from OpenAPI 3.1 specifications.
 */
if (rawArgs[0] === "gateway") {
  const {generateGateway} = await import("./gateway/generateGateway.js");

  const gatewayArgv = await yargs(rawArgs.slice(1))
    .version(false)
    .scriptName("wsdl-tsc gateway")
    .option("gateway-target", gatewayTargetOption)
    .usage("$0 --openapi-file <file> --client-dir <dir> --gateway-dir <dir> --gateway-service-name <slug> --gateway-version-prefix <slug> [options]")
    .option('model', standaloneModelOption)
    .options(checkedPlanningOptions)
    .option('wsdl-source', {type: 'string', desc: 'Original WSDL for checked gateway generation'})
    .option("openapi-file", {
      type: "string",
      demandOption: true,
      desc: "Path to OpenAPI 3.1 JSON/YAML file"
    })
    .option("client-dir", {
      type: "string",
      demandOption: true,
      desc: "Path to client directory (where client.ts is located)"
    })
    .option("gateway-dir", {
      type: "string",
      demandOption: true,
      desc: "Output directory for gateway code"
    })
    .option("gateway-version-prefix", {
      type: "string",
      demandOption: true,
      desc: "Version prefix for URN generation (e.g. v1, v2, urn:1.0.2:schema)"
    })
    .option("gateway-service-name", {
      type: "string",
      demandOption: true,
      desc: "Service identifier for URN generation"
    })
    .option("import-extensions", {
      type: "string",
      choices: ["js", "ts", "bare"],
      default: "js",
      desc: "Import-extension mode for generated TypeScript modules",
    })
    .option("gateway-default-status-codes", {
      type: "string",
      desc: "Comma-separated status codes to backfill with default response (default: 200,400,401,403,404,409,422,429,500,502,503,504)"
    })
    .option("catalog-file", {
      type: "string",
      desc: "Path to catalog.json for operation metadata (enables type-safe handlers)"
    })
    .option("gateway-client-class-name", {
      type: "string",
      desc: "Override auto-detected SOAP client class name"
    })
    .option("gateway-decorator-name", {
      type: "string",
      desc: "Fastify decorator name for client (default: derived from service slug)"
    })
    .option("gateway-stub-handlers", {
      type: "boolean",
      default: false,
      desc: "Generate stub handlers instead of full implementations"
    })
    .option("gateway-skip-plugin", {
      type: "boolean",
      default: false,
      desc: "Skip generating plugin.ts wrapper"
    })
    .option("gateway-skip-runtime", {
      type: "boolean",
      default: false,
      desc: "Skip generating runtime.ts utilities"
    })
    .option("openapi-flatten-array-wrappers", {
      type: "boolean",
      default: true,
      desc: "Generate runtime unwrap for ArrayOf* wrapper types (default: true)"
    })
    .strict()
    .help()
    .parse();

  if (gatewayArgv.model === 'checked-components-v1') {
    await runCheckedStandaloneHttp(gatewayArgv, ['client-dir', 'gateway-dir', 'gateway-target'], options => generateCheckedGateway({
      ...options, target: gatewayArgv['gateway-target'], clientOutDir: gatewayArgv['client-dir'], gatewayDir: gatewayArgv['gateway-dir'],
    }));
  }
  if (gatewayArgv['gateway-target'] === 'cloudflare-workers') handleCLIError('Workers gateways require --model checked-components-v1');
  rejectCheckedPlanningOptions(gatewayArgv);
  if (gatewayArgv['wsdl-source']) handleCLIError('Gateway --wsdl-source requires --model checked-components-v1');

  // Parse default response status codes
  let defaultResponseStatusCodes: number[] | undefined;
  if (gatewayArgv["gateway-default-status-codes"]) {
    try {
      defaultResponseStatusCodes = parseStatusCodes(
        String(gatewayArgv["gateway-default-status-codes"]),
        "--gateway-default-status-codes"
      );
    } catch (err) {
      handleCLIError(err);
    }
  }

  const outDir = path.resolve(gatewayArgv["gateway-dir"] as string);
  const clientDir = path.resolve(gatewayArgv["client-dir"] as string);

  await generateGateway({
    openapiFile: gatewayArgv["openapi-file"] as string,
    outDir,
    clientDir,
    versionSlug: gatewayArgv["gateway-version-prefix"] as string,
    serviceSlug: gatewayArgv["gateway-service-name"] as string,
    defaultResponseStatusCodes,
    imports: gatewayArgv["import-extensions"] as "js" | "ts" | "bare",
    catalogFile: gatewayArgv["catalog-file"] as string | undefined,
    clientClassName: gatewayArgv["gateway-client-class-name"] as string | undefined,
    clientDecoratorName: gatewayArgv["gateway-decorator-name"] as string | undefined,
    stubHandlers: gatewayArgv["gateway-stub-handlers"] as boolean,
    // Only override defaults if explicitly skipping (otherwise let generateGateway decide based on stubHandlers)
    emitPlugin: gatewayArgv["gateway-skip-plugin"] ? false : undefined,
    emitRuntime: gatewayArgv["gateway-skip-runtime"] ? false : undefined,
    flattenArrayWrappers: gatewayArgv["openapi-flatten-array-wrappers"] as boolean | undefined,
  });

  success(`Gateway code generated in ${outDir}`);
  process.exit(0);
}

/**
 * Command handler for "app" subcommand
 *
 * This branch handles the Fastify application generation mode, which creates a runnable
 * Fastify server that uses the generated gateway plugin and SOAP client.
 */
if (rawArgs[0] === "app") {
  const {generateApp} = await import("./app/generateApp.js");

  const appArgv = await yargs(rawArgs.slice(1))
    .version(false)
    .scriptName("wsdl-tsc app")
    .option("gateway-target", gatewayTargetOption)
    .usage("$0 --client-dir <dir> --gateway-dir <dir> --openapi-file <file> [--catalog-file <file>] [--app-dir <dir>] [options]")
    .option('model', standaloneModelOption)
    .options(checkedPlanningOptions)
    .options(checkedRouteOptions)
    .option('wsdl-source', {type: 'string', desc: 'Original WSDL for checked app generation'})
    .option('test-dir', {type: 'string', desc: 'Checked app test scaffold output'})
    .option('force-test', {type: 'boolean', default: false, desc: 'Overwrite existing checked test scaffold files'})
    .option("client-dir", {
      type: "string",
      demandOption: true,
      desc: "Path to client directory (where client.ts is located)"
    })
    .option("gateway-dir", {
      type: "string",
      demandOption: true,
      desc: "Path to gateway directory (where plugin.ts is located)"
    })
    .option("openapi-file", {
      type: "string",
      demandOption: true,
      desc: "Path to OpenAPI spec file"
    })
    .option("catalog-file", {
      type: "string",
      desc: "Path to catalog.json (default: {client-dir}/catalog.json)"
    })
    .option("app-dir", {
      type: "string",
      desc: "Output directory for generated app (default: sibling to gateway-dir, named 'app')"
    })
    .option("import-extensions", {
      type: "string",
      choices: ["js", "ts", "bare"],
      desc: "Import-extension mode for generated TypeScript modules (inferred from catalog when available)"
    })
    .option("host", {
      type: "string",
      default: "127.0.0.1",
      desc: "Default server host"
    })
    .option("port", {
      type: "number",
      default: 3000,
      desc: "Default server port"
    })
    .option("prefix", {
      type: "string",
      default: "",
      desc: "Route prefix"
    })
    .option("logger", {
      type: "boolean",
      default: true,
      desc: "Enable Fastify logger"
    })
    .option("openapi-mode", {
      type: "string",
      choices: ["copy", "reference"],
      default: "copy",
      desc: "How to handle OpenAPI file: copy into app dir or reference original"
    })
    .option("security-config-file", {
      type: "string",
      desc: "Path to security.json configuration used to scaffold upstream SOAP security",
    })
    .option("force", {
      type: "boolean",
      default: false,
      desc: "Overwrite existing scaffold files"
    })
    .strict()
    .help()
    .parse();

  if (appArgv.model === 'checked-components-v1') {
    const appDir = appArgv['app-dir'], testDir = appArgv['test-dir'];
    if (!appDir) handleCLIError('checked-components-v1 requires explicit --app-dir');
    if (appArgv['force-test'] && !testDir) handleCLIError('--force-test requires --test-dir');
    await runCheckedStandaloneHttp(appArgv, ['client-dir', 'gateway-dir', 'gateway-target', 'app-dir', 'host', 'port', 'force', 'test-dir', 'force-test'],
      options => scaffoldCheckedApp({...options, appDir, target: appArgv['gateway-target'], clientOutDir: appArgv['client-dir'], gatewayDir: appArgv['gateway-dir'],
        host: explicitOption('host') ? appArgv.host : undefined, port: explicitOption('port') ? appArgv.port : undefined, force: appArgv.force, test: testDir ? {testDir, force: appArgv['force-test']} : undefined}));
  }
  if (appArgv['gateway-target'] === 'cloudflare-workers') handleCLIError('Workers gateways require --model checked-components-v1');
  rejectCheckedPlanningOptions(appArgv);
  if (appArgv['wsdl-source'] || appArgv['test-dir'] || appArgv['force-test'] || appArgv['gateway-version-prefix'] || appArgv['gateway-service-name']) {
    handleCLIError('App source, route and test controls require --model checked-components-v1');
  }

  const clientDir = path.resolve(String(appArgv["client-dir"]));
  const gatewayDir = path.resolve(String(appArgv["gateway-dir"]));
  const openapiFile = path.resolve(String(appArgv["openapi-file"]));

  // Determine catalog file path
  const catalogFile = appArgv["catalog-file"]
    ? path.resolve(String(appArgv["catalog-file"]))
    : path.join(clientDir, "catalog.json");

  // Determine app directory (default: sibling to gateway-dir, named 'app')
  const appDir = appArgv["app-dir"]
    ? path.resolve(String(appArgv["app-dir"]))
    : path.join(path.dirname(gatewayDir), "app");

  // Infer import-extensions from catalog if not explicitly provided
  let imports = appArgv["import-extensions"] as "js" | "ts" | "bare" | undefined;
  if (!imports && fs.existsSync(catalogFile)) {
    try {
      const catalog = readLegacyCatalogFile(catalogFile);
      imports = catalog?.options?.imports || "js";
    } catch (err) {
      if (err instanceof CatalogError && err.category === "incompatible-artifact") throw err;
      // If catalog read fails, fall back to "js"
      imports = "js";
    }
  } else if (!imports) {
    imports = "js";
  }

  await generateApp({
    clientDir,
    gatewayDir,
    openapiFile,
    catalogFile,
    appDir,
    imports,
    host: String(appArgv.host),
    port: Number(appArgv.port),
    prefix: String(appArgv.prefix),
    logger: Boolean(appArgv.logger),
    openapiMode: appArgv["openapi-mode"] as "copy" | "reference",
    force: Boolean(appArgv.force),
    securityConfigFile: appArgv["security-config-file"] ? path.resolve(String(appArgv["security-config-file"])) : undefined,
  });

  process.exit(0);
}

if (rawArgs[0] === "pipeline" && hasServicesConfig) {
  const argv = await yargs(rawArgs.slice(1)).version(false).scriptName("wsdl-tsc pipeline")
    .option("services-config", {type: "string", demandOption: true, desc: "Multi-service generation configuration; exclusive with single-source pipeline flags"})
    .strict().help().parse();
  try {
    const {loadMultiServiceConfig, runMultiServicePipeline} = await import("./multiServicePipeline.js");
    const result = await runMultiServicePipeline(await loadMultiServiceConfig(argv["services-config"]));
    success(`Composed gateway written to ${result.pluginFile}`);
    success(`Combined OpenAPI specification written to ${result.openapiFile}`);
  } catch (error) {handleCLIError(error);}
}

if (rawArgs[0] === "pipeline" && !hasServicesConfig) {
  const pipelineArgv = await yargs(rawArgs.slice(1))
    .version(false)
    .scriptName("wsdl-tsc pipeline")
    .option("gateway-target", gatewayTargetOption)
    .option("services-config", {type: "string", desc: "Compose independent service pipelines from JSON; exclusive with single-source flags"})
    .usage("$0 --wsdl-source <file|url> [--client-dir <dir>] [--openapi-file <path>] [--gateway-dir <dir> --gateway-service-name <slug> --gateway-version-prefix <slug>] [--catalog-file <path>] [options]")
    .option("wsdl-source", {type: "string", demandOption: true, desc: "Path or URL to the WSDL"})
    .option("model", {type: "string", choices: ["legacy", "checked-components-v1"], default: "legacy", desc: "Generation model; components derive unambiguous WSDL selections"})
    .options(checkedPlanningOptions)
    // Per-artifact outputs
    .option("client-dir", {
      type: "string",
      desc: "Output directory for generated client (client.ts, types.ts, utils.ts)"
    })
    .option("openapi-file", {
      type: "string",
      desc: "Output base or file for OpenAPI (enables OpenAPI generation when provided)"
    })
    .option("gateway-dir", {
      type: "string",
      desc: "Output directory for gateway code (enables gateway generation when provided)"
    })
    .option("catalog-file", {
      type: "string",
      desc: "Output path for catalog.json (default: co-located with the first selected output)"
    })
    .option("clean", {
      type: "boolean",
      default: false,
      desc: "Remove existing contents of the client output directory before generation (safety: will refuse if it resolves to project root)"
    })
    // Compiler flags
    .option("import-extensions", {type: "string", choices: ["js", "ts", "bare"], default: "js"})
    .option("client-attributes-key", {type: "string", default: "$attributes"})
    .option("client-class-name", {type: "string"})
    .option("client-bigint-as", {type: "string", choices: ["string", "number"], default: "string"})
    .option("client-choice-mode", {type: "string", choices: ["all-optional", "union"], default: "all-optional"})
    .option("client-date-as", {type: "string", choices: ["string", "Date"], default: "string"})
    .option("client-decimal-as", {type: "string", choices: ["string", "number"], default: "string"})
    .option("client-fail-on-unresolved", {type: "boolean", default: false})
    .option("client-int64-as", {type: "string", choices: ["string", "number", "bigint"], default: "string"})
    .option("client-nillable-as-optional", {type: "boolean", default: false})
    // OpenAPI flags
    .option("openapi-format", {
      type: "string",
      choices: ["json", "yaml", "both"],
      desc: "OpenAPI output format (default json)"
    })
    .option("openapi-title", {type: "string"})
    .option("openapi-version-tag", {type: "string"})
    .option("openapi-tag-style", {type: "string", choices: ["default", "first", "service"], default: "default"})
    .option("openapi-servers", {type: "string"})
    .option("openapi-base-path", {type: "string"})
    .option("openapi-path-style", {type: "string", choices: ["kebab", "asis", "lower"], default: "kebab"})
    .option("openapi-default-method", {
      type: "string",
      choices: ["post", "get", "put", "patch", "delete"],
      default: "post"
    })
    .option("openapi-security-config-file", {type: "string", alias: "openapi-security-file"})
    .option("openapi-tags-file", {type: "string"})
    .option("openapi-ops-file", {type: "string"})
    .option("openapi-closed-schemas", {type: "boolean", default: false})
    .option("openapi-flatten-array-wrappers", {
      type: "boolean",
      default: true,
      desc: "Flatten ArrayOf* wrapper types to plain arrays in schemas (default: true)"
    })
    .option("openapi-prune-unused-schemas", {type: "boolean", default: false})
    .option("openapi-envelope-namespace", {type: "string"})
    .option("openapi-error-namespace", {type: "string"})
    // Gateway flags
    .option("gateway-service-name", {
      type: "string",
      desc: "Service name for gateway URN generation (required when --gateway-dir is provided)"
    })
    .option("gateway-version-prefix", {
      type: "string",
      desc: "Version prefix for gateway URN generation (required when --gateway-dir is provided)"
    })
    .option("gateway-default-status-codes", {
      type: "string",
      desc: "Comma-separated status codes for gateway (default: 200,400,401,403,404,409,422,429,500,502,503,504)"
    })
    .option("gateway-client-class-name", {
      type: "string",
      desc: "Override auto-detected SOAP client class name for gateway"
    })
    .option("gateway-decorator-name", {
      type: "string",
      desc: "Fastify decorator name for client (default: derived from service slug)"
    })
    .option("gateway-stub-handlers", {
      type: "boolean",
      default: false,
      desc: "Generate stub handlers instead of full implementations"
    })
    .option("gateway-skip-plugin", {
      type: "boolean",
      default: false,
      desc: "Skip generating plugin.ts wrapper"
    })
    .option("gateway-skip-runtime", {
      type: "boolean",
      default: false,
      desc: "Skip generating runtime.ts utilities"
    })
    // App scaffold flags
    .option("init-app", {
      type: "boolean",
      default: false,
      desc: "Scaffold a runnable Fastify application (one-time setup, requires --client-dir, --gateway-dir, --openapi-file)"
    })
    .option("force-init", {
      type: "boolean",
      default: false,
      desc: "Overwrite existing scaffold files when using --init-app"
    })
    .option("generate-app", {
      type: "boolean",
      default: false,
      hidden: true,  // deprecated, use --init-app
    })
    .option("app-dir", {
      type: "string",
      desc: "Output directory for generated app (default: sibling to gateway-dir, named 'app')"
    })
    .option("app-openapi-mode", {
      type: "string",
      choices: ["copy", "reference"],
      default: "copy",
      desc: "How to handle OpenAPI file in app: copy or reference"
    })
    .option("app-host", {
      type: "string",
      default: "127.0.0.1",
      desc: "Default server host for app scaffold"
    })
    .option("app-port", {
      type: "number",
      default: 3000,
      desc: "Default server port for app scaffold"
    })
    .option("app-prefix", {
      type: "string",
      default: "",
      desc: "Route prefix for app scaffold"
    })
    // Test generation flags
    .option("test-dir", {
      type: "string",
      desc: "Output directory for generated Vitest test suite"
    })
    .option("force-test", {
      type: "boolean",
      default: false,
      desc: "Overwrite existing test files when using --test-dir"
    })
    .option("stream-config", {
      type: "string",
      desc: "Path to a stream configuration JSON file (ADR-002). Applied to every stage that consumes the compiled catalog."
    })
    .strict()
    .help()
    .parse();

  if (pipelineArgv.model === 'checked-components-v1') {
    const allowed = new Set(['model', 'checked-config', 'checked-report', 'checked-draft', 'force-checked-files', 'wsdl-source', 'client-dir', 'gateway-dir', 'openapi-file',
      'gateway-target', 'gateway-service-name', 'gateway-version-prefix', 'init-app', 'app-dir', 'app-host', 'app-port', 'force-init',
      'test-dir', 'force-test', 'help', 'openapi-format']);
    for (const arg of rawArgs.slice(1).filter(a => a.startsWith('--'))) {
      if (!allowed.has(arg.slice(2).split('=')[0]!)) handleCLIError(`Unsupported checked model option: ${arg.split('=')[0]}`);
    }
    if (pipelineArgv['gateway-target'] === 'cloudflare-workers' && !pipelineArgv['init-app'] && (explicitOption('app-host') || explicitOption('app-port')))
      handleCLIError('Use --init-app to configure the Worker development address');
    if (pipelineArgv['init-app'] && !pipelineArgv['app-dir']) handleCLIError(`${pipelineArgv.model} requires explicit --app-dir with --init-app`);
    if (pipelineArgv['openapi-format'] && pipelineArgv['openapi-format'] !== 'json') handleCLIError(`${pipelineArgv.model} emits JSON OpenAPI only`);
    const diagnosticPaths = {...pipelineArgv, 'app-dir': pipelineArgv['init-app'] ? pipelineArgv['app-dir'] : undefined};
    const validatePlanPaths = () => assertCheckedDiagnosticPaths(diagnosticPaths, pipelineArgv['wsdl-source']);
    validatePlanPaths();
    await runCheckedGenerationCommand(pipelineArgv, checkedComponents => runGenerationPipeline({
      model: 'checked-components-v1', checkedComponents,
      wsdl: pipelineArgv['wsdl-source'], catalogOut: '',
      clientOutDir: pipelineArgv['client-dir'],
      openapi: {outFile: pipelineArgv['openapi-file']},
      gateway: {target: pipelineArgv['gateway-target'], outDir: pipelineArgv['gateway-dir'] ?? '', serviceSlug: pipelineArgv['gateway-service-name'] ?? '',
        versionSlug: pipelineArgv['gateway-version-prefix'] ?? ''},
      app: pipelineArgv['init-app'] ? {appDir: pipelineArgv['app-dir'] ?? '', force: pipelineArgv['force-init'],
        host: explicitOption('app-host') ? pipelineArgv['app-host'] : undefined, port: explicitOption('app-port') ? pipelineArgv['app-port'] : undefined} : undefined,
      test: pipelineArgv['test-dir'] ? {testDir: pipelineArgv['test-dir'], force: pipelineArgv['force-test']} : undefined,
    }), validatePlanPaths);
  }
  if (pipelineArgv['gateway-target'] === 'cloudflare-workers') handleCLIError('Workers gateways require --model checked-components-v1');
  if (pipelineArgv['checked-config']) handleCLIError('--checked-config requires --model checked-components-v1');
  if (pipelineArgv['checked-report'] || pipelineArgv['checked-draft'] || pipelineArgv['force-checked-files']) handleCLIError('Planning files require checked-components-v1');

  const format = (pipelineArgv["openapi-format"] as "json" | "yaml" | "both") ?? "json";

  const clientOut = pipelineArgv["client-dir"] as string | undefined;
  const openapiOut = pipelineArgv["openapi-file"] as string | undefined;
  const gatewayOut = pipelineArgv["gateway-dir"] as string | undefined;
  const catalogOutArg = pipelineArgv["catalog-file"] as string | undefined;

  if (!clientOut && !openapiOut && !gatewayOut) {
    handleCLIError("At least one of --client-dir, --openapi-file, or --gateway-dir must be provided for pipeline generation. Use compile for catalog-only output.");
  }

  // Determine catalog output path (always required since we always compile WSDL)
  let catalogOut: string;
  if (catalogOutArg) {
    catalogOut = path.resolve(catalogOutArg);
  } else if (clientOut) {
    // Default to client-dir/catalog.json
    catalogOut = path.join(path.resolve(clientOut), "catalog.json");
  } else if (openapiOut) {
    // Default to openapi-file-dir/catalog.json
    const openapiDir = path.dirname(path.resolve(openapiOut));
    catalogOut = path.join(openapiDir, "catalog.json");
  } else if (gatewayOut) {
    // Default to gateway-dir/catalog.json
    catalogOut = path.join(path.resolve(gatewayOut), "catalog.json");
  } else {
    throw new Error("Pipeline output validation did not select a catalog location.");
  }

  // Handle --clean flag for client output
  if (pipelineArgv.clean && clientOut) {
    const clientOutDir = path.resolve(clientOut);
    const projectRoot = path.resolve(process.cwd());
    if (clientOutDir === projectRoot) {
      handleCLIError("Refusing to clean project root. Choose a subdirectory for --client-dir.", 2);
    }
    if (fs.existsSync(clientOutDir)) {
      fs.rmSync(clientOutDir, {recursive: true, force: true});
    }
  }

  // Resolve --init-app (new name) or --generate-app (deprecated alias)
  const initApp = (pipelineArgv["init-app"] as boolean) || (pipelineArgv["generate-app"] as boolean);
  const forceInit = pipelineArgv["force-init"] as boolean;

  let servers = parseServers(pipelineArgv["openapi-servers"] as string | undefined);

  // Default OpenAPI servers to localhost when scaffolding an app and no explicit servers provided
  if (initApp && servers.length === 0) {
    servers = ["http://localhost:3000"];
  }

  // Validate gateway requirements
  validateGatewayRequirements(
    gatewayOut,
    openapiOut,
    pipelineArgv["gateway-service-name"] as string | undefined,
    pipelineArgv["gateway-version-prefix"] as string | undefined
  );

  // Parse gateway default response status codes if provided
  let gatewayDefaultResponseStatusCodes: number[] | undefined;
  if (pipelineArgv["gateway-default-status-codes"]) {
    try {
      gatewayDefaultResponseStatusCodes = parseStatusCodes(
        String(pipelineArgv["gateway-default-status-codes"]),
        "--gateway-default-status-codes"
      );
    } catch (err) {
      handleCLIError(err);
    }
  }

  // Build options using helpers
  const compilerOptions = buildCompilerOptionsFromArgv(pipelineArgv);
  const openApiOptions = openapiOut
    ? buildOpenApiOptionsFromArgv(pipelineArgv, format, servers)
    : undefined;

  // Validate app scaffold requirements
  if (initApp) {
    if (!clientOut || !gatewayOut || !openapiOut) {
      handleCLIError("--init-app requires --client-dir, --gateway-dir, and --openapi-file to be set");
    }
  }

  // Validate test generation requirements
  const testDir = pipelineArgv["test-dir"] as string | undefined;
  const forceTest = pipelineArgv["force-test"] as boolean;
  if (testDir) {
    if (!clientOut || !gatewayOut) {
      handleCLIError("--test-dir requires --client-dir and --gateway-dir to be set");
    }
  }

  await runGenerationPipeline({
    wsdl: pipelineArgv["wsdl-source"] as string,
    clientOutDir: clientOut ? path.resolve(clientOut) : undefined,
    catalogOut,
    compiler: compilerOptions,
    streamConfigFile: pipelineArgv["stream-config"] as string | undefined,
    openapi: openApiOptions ? {
      ...openApiOptions,
      outFile: path.resolve(openapiOut!),
    } : undefined,
    gateway: gatewayOut ? {
      defaultResponseStatusCodes: gatewayDefaultResponseStatusCodes,
      outDir: path.resolve(gatewayOut),
      serviceSlug: pipelineArgv["gateway-service-name"] as string,
      versionSlug: pipelineArgv["gateway-version-prefix"] as string,
      clientClassName: pipelineArgv["gateway-client-class-name"] as string | undefined,
      clientDecoratorName: pipelineArgv["gateway-decorator-name"] as string | undefined,
      stubHandlers: pipelineArgv["gateway-stub-handlers"] as boolean,
      emitPlugin: pipelineArgv["gateway-skip-plugin"] ? false : undefined,
      emitRuntime: pipelineArgv["gateway-skip-runtime"] ? false : undefined,
    } : undefined,
    app: initApp ? {
      appDir: pipelineArgv["app-dir"]
        ? path.resolve(pipelineArgv["app-dir"] as string)
        : path.join(path.dirname(path.resolve(gatewayOut!)), "app"),
      openapiMode: pipelineArgv["app-openapi-mode"] as "copy" | "reference",
      force: forceInit,
      host: pipelineArgv["app-host"] as string,
      port: pipelineArgv["app-port"] as number,
      prefix: pipelineArgv["app-prefix"] as string,
      securityConfigFile: (pipelineArgv["openapi-security-config-file"] || pipelineArgv["openapi-security-file"]) as string | undefined,
    } : undefined,
    test: testDir ? {
      testDir: path.resolve(testDir),
      force: forceTest,
    } : undefined,
  });

  process.exit(0);
}
