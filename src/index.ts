/**
 * TypeScript WSDL Client Generator - API Entry Point
 *
 * This module exports the public API for programmatic usage of the TypeScript WSDL client
 * generator. It provides functions for:
 *
 * 1. Compiling WSDL to TypeScript client code (compileWsdlToProject)
 * 2. Generating OpenAPI specifications from WSDL (generateOpenAPI)
 * 3. Running the full generation pipeline (runGenerationPipeline)
 *
 * These functions provide a way to integrate the generator into other tools and workflows
 * without relying on the command-line interface.
 */
import fs from "node:fs";
import path from "node:path";
import type {CompilerOptions} from "./config.js";
import {resolveCompilerOptions} from "./config.js";
import {loadWsdl} from "./loader/wsdlLoader.js";
import {compileCatalog} from "./compiler/schemaCompiler.js";
import {generateTypes} from "./client/generateTypes.js";
import {generateUtils} from "./client/generateUtils.js";
import {generateCatalog} from "./compiler/generateCatalog.js";
import {generateClient} from "./client/generateClient.js";
import {generateOperations} from "./client/generateOperations.js";
import {info} from "./util/cli.js";

export {generateOpenAPI} from "./openapi/generateOpenAPI.js";
export {generateGateway} from "./gateway/generateGateway.js";
export {
  buildSecurity,
  loadSecurityConfigFile,
  parseSecurityConfig,
  SecurityConfigError,
  type SecurityConfig,
  type UpstreamSecurityConfig,
} from "./util/securityConfig.js";
export {generateTests} from "./test/generateTests.js";
export {runGenerationPipeline} from "./pipeline.js";
export type {PipelineOptions} from './pipeline.js';
export type {GatewayTarget} from './gateway/checkedWorker.js';
export {runMultiServicePipeline, loadMultiServiceConfig} from './multiServicePipeline.js';
export type {MultiServicePipelineOptions, MultiServicePipelineResult, MultiServiceEntry} from './multiServicePipeline.js';
export {composeOpenApiDocuments} from './openapi/composeOpenAPI.js';
export type {ComposedOpenApiDocument, OpenApiCompositionEntry, OpenApiCompositionOptions} from './openapi/composeOpenAPI.js';
export {generateCheckedClient, generateCheckedOpenAPI, generateCheckedGateway, scaffoldCheckedApp} from './checkedPipeline.js';
export type {CheckedClientOptions, CheckedClientResult, CheckedOpenAPIOptions, CheckedOpenAPIResult,
  CheckedGatewayOptions, CheckedAppOptions} from './checkedPipeline.js';
export type {CheckedComponentOptions, CheckedInventory} from './checkedPipeline.js';
export type {CheckedStreamSelection, CheckedStreamSpec} from './compiler/componentStreamPlan.js';
export type {CheckedStreamXmlLimits} from './compiler/componentStreamSoap.js';
export type {CheckedStream, CheckedStreamCompletion} from './client/checkedStream.js';
export {checkedStreamResponse} from './client/checkedStream.js';
export {checkedComponentStreamRuntimeV1} from './client/directClientRuntime.js';
export type {CheckedComponentResponseBranches} from './checkedPipeline.js';
export {planCheckedComponents, formatCheckedComponentPlan, writeCheckedPlanningFile, CheckedPlanningError} from './checkedPlanning.js';
export type {CheckedComponentPlan, ComponentPlanBlocker} from './checkedPlanning.js';
export {inspectCheckedResponse} from './checkedResponseInspection.js';
export type {CheckedResponseInspectionOptions, CheckedResponseInspectionReport, CheckedResponseCorrectionTarget} from './checkedResponseInspection.js';
export type {ComponentRecordProjectionSpec, ComponentRecordProjectionAssociation} from './compiler/componentRecordProjection.js';
export {
  loadStreamConfigFile,
  parseStreamConfig,
  StreamConfigError,
  type OperationStreamMetadata,
  type ShapeCatalogRef,
  type StreamConfig,
} from "./util/streamConfig.js";
export {applyShapeCatalogs, type ApplyShapeCatalogsOptions} from "./compiler/shapeResolver.js";
export {checkedDirectRuntimeV1, checkedComponentRuntimeV1, checkedComponentRuntimeV2, checkedComponentRuntimeV3,
  checkedComponentRuntimeV4, checkedComponentRuntimeV5, checkedComponentRuntimeV6, checkedComponentRuntimeV7} from './client/checkedDirectRuntime.js';

// noinspection JSUnusedGlobalSymbols
/**
 * Compiles a WSDL file to TypeScript client code
 *
 * This function is the main programmatic entry point for generating TypeScript
 * client code from a WSDL file. It performs the full compilation process:
 *
 * 1. Loading and parsing the WSDL document
 * 2. Compiling the WSDL into a structured catalog
 * 3. Generating TypeScript artifacts (client, types, utilities)
 * 4. Optionally emitting a JSON catalog for introspection
 *
 * The function ensures the output directory exists and handles errors properly.
 *
 * @param {Object} input - Input configuration
 * @param {string} input.wsdl - Path or URL to the WSDL file
 * @param {string} input.outDir - Output directory for generated code
 * @param {CompilerOptions} [input.options] - Optional compiler configuration
 * @returns {Promise<void>}
 * @throws {Error} If no schemas or operations are found, or if compilation fails
 */
export async function compileWsdlToProject(
  input: {
    wsdl: string;
    outDir: string;
    options?: CompilerOptions;
    /** Path to a stream configuration JSON file (ADR-002). Takes precedence over `streamConfig` when both are set. */
    streamConfigFile?: string;
    /** In-memory stream configuration. Ignored when `streamConfigFile` is set. */
    streamConfig?: import("./util/streamConfig.js").StreamConfig;
  }
): Promise<void> {
  // Merge defaults with overrides, always set wsdl+out
  const finalOptions = resolveCompilerOptions(
    input.options || {},
    {
      wsdl: input.wsdl,
      out: input.outDir,
    }
  );

  // Resolve stream configuration.
  const {loadStreamConfigFile} = await import("./util/streamConfig.js");
  const streamConfig = input.streamConfigFile
    ? loadStreamConfigFile(input.streamConfigFile)
    : input.streamConfig;

  // Load & compile
  const wsdlCatalog = await loadWsdl(input.wsdl);
  info(`Loaded WSDL: ${wsdlCatalog.wsdlUri}`);
  if (wsdlCatalog.schemas.length === 0) {
    throw new Error(`No schemas found in WSDL: ${input.wsdl}`);
  }
  info(`Schemas discovered: ${wsdlCatalog.schemas.length}`);

  const compiled = compileCatalog(wsdlCatalog, finalOptions, streamConfig);

  // Apply companion-catalog shape resolution when a stream config is present.
  if (streamConfig) {
    const {applyShapeCatalogs} = await import("./compiler/shapeResolver.js");
    const shapeBaseDir = input.streamConfigFile
      ? path.dirname(path.resolve(input.streamConfigFile))
      : path.dirname(path.resolve(input.wsdl));
    await applyShapeCatalogs(compiled, streamConfig, {baseDir: shapeBaseDir});
  }
  info(`Compiled WSDL: ${wsdlCatalog.wsdlUri}`);

  // check if we have any data models and operations
  if (compiled.types.length === 0 && compiled.aliases.length === 0) {
    throw new Error(`No types or aliases compiled from WSDL: ${input.wsdl}`);
  } else {
    info(`Types discovered: ${compiled.types.length}`);
    info(`Aliases discovered: ${compiled.aliases.length}`);
    for (const note of compiled.diagnostics?.notes ?? []) {
      info(`Note: ${note}`);
    }
  }
  if (compiled.operations.length === 0) {
    throw new Error(`No operations compiled from WSDL: ${input.wsdl}`);
  } else {
    info(`Operations discovered: ${compiled.operations.length}`);
  }

  // Emit artifacts
  const typesFile = path.join(input.outDir, "types.ts");
  const utilsFile = path.join(input.outDir, "utils.ts");
  const operationsFile = path.join(input.outDir, "operations.ts");
  const catalogFile = path.join(input.outDir, "catalog.json");
  const clientFile = path.join(input.outDir, "client.ts");

  // Prepare output dir
  try {
    fs.mkdirSync(input.outDir, {recursive: true});
  } catch (e) {
    throw new Error(`Failed to create output directory '${input.outDir}': ${e instanceof Error ? e.message : String(e)}`);
  }

  // Emit files
  generateClient(clientFile, compiled);
  generateTypes(typesFile, compiled);
  generateUtils(utilsFile, compiled);
  generateOperations(operationsFile, compiled);

  if (compiled.options.catalog) {
    generateCatalog(catalogFile, compiled);
  }
}

export {assessSchemaSource, serializeAssessmentReport, parseAssessmentReport, assessmentExitCode, ASSESSMENT_VERSION, ASSESSMENT_BASIS} from './compiler/checkedAssessment.js';
export type {ApplicationGroupsOptions, ApplicationGroupName} from './compiler/applicationGroups.js';
export type {CheckedAssessmentReport, AssessmentObligation, AssessedOperation, AssessmentStatus} from './compiler/checkedAssessment.js';
export type {CheckedPayloadDiagnostic} from './compiler/payloadDiagnostics.js';
export type {ComponentHeaderProcessor, ComponentHeaderProcessors, ComponentHeaderProcessingContext} from './compiler/componentSoapHeaders.js';
