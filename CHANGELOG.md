# Changelog

> Entry style: one-line, no file lists, no vague phrasing.
> (@agents see .github/copilot-instructions.md for details)

All notable changes to this project will be documented in this file.

The format is based on Keep a Changelog, and this project adheres to Semantic Versioning.

## [Unreleased]

## [1.17.1] - 2026-12-06

- feat(gateway): add opt-in buffered Worker SOAP limits.

- build(deps): update js-yaml to 5.5.1.

## [1.17.0] - 2026-12-06

- fix(deps-dev): patch glob, minimatch, and cross-spawn in the development toolchain.

- build(deps-dev): refresh ESLint, TypeScript ESLint, Node.js types, and Vitest.

- build(deps): update Node SOAP to 1.14.2 in the runtime and generated Fastify apps.

- test(gateway): launch the installed workerd executable in packed gateway checks on Linux and Windows.

- fix(cli): protect checked gateway artifacts and scaffold files from planning output paths.

- feat(gateway): mark completed checked NDJSON responses on opt-in Fastify and Cloudflare Workers routes.

- feat(gateway): stream checked SOAP 1.1 records as NDJSON from generated Cloudflare Workers.

- fix(gateway): enable Node.js compatibility for Wrangler deployments of generated checked Workers.

- feat(gateway): support an outbound Cloudflare mTLS certificate binding for generated checked Workers.

- test(research): exercise certificate-bound SOAP requests and NTLM connection reuse in local workerd.

- feat(gateway): configure checked Worker credentials and declared SOAP headers from bindings and compare packed hosts in CI.

- fix(checked): inspect saved SOAP responses above 1 MiB and derive Worker deployment names from the service, port and REST base path.

- feat(gateway): generate an opt-in Cloudflare Workers host for checked component gateways.

- fix(gateway): remove the Worker request-size cutoff, honor Wrangler development and module settings, and expose Fastify's native `bodyLimit` on checked hosts.
- docs(streaming): update ADR-002 and retire its checkout-only plan references.
- docs(workflow): require cleanup at task closeout and after release draft verification.
- docs(qualification): remove references to discarded local verification output.
- docs(streaming): record Escapia v1.16.0 fixture acceptance.

## [1.16.0] - 2026-11-23

- fix(loader): resolve hosted relative XSD imports on Windows.
- docs(readme): clarify the SOAP integration problem, tool fit and WSDL URL setup.
- docs(repo): refocus the README and reconcile checked streaming guidance.

## [1.15.0] - 2026-11-23

- test(checked): reuse cached npm dependencies during installed streaming qualification.
- fix(checked): preserve streamed SOAP request scope, response limits, OpenAPI references and operation inspection.
- feat(checked): stream natively validated SOAP 1.1 records through typed clients and NDJSON or JSON-array gateway routes.
- docs(roadmap): prepare checked streaming implementation and installed qualification.

## [1.14.0] - 2026-11-22

- feat(checked): validate declared string attributes on elements matched directly by scoped lax wildcards.
- feat(checked): qualify inherited lax wildcard tails.

## [1.13.0] - 2026-11-22

- feat(checked): qualify SOAP 1.2 operations with scoped lax wildcards.

## [1.12.1] - 2026-11-21

- feat(checked): qualify closed document/literal operations using the complete pinned schema index.
- fix(checked): explain missing WSDL ports and surface native schema diagnostics.
- fix(checked): run generated apps and scaffold tests with literal URL delimiters in artifact directory names.

## [1.12.0] - 2026-11-20

- feat(checked): generate OpenAPI, gateways, apps and tests through standalone CLI commands and package-root APIs.

## [1.11.1] - 2026-11-20

- ci(release): publish the validated npm archive from the guarded build attempt.
- perf(ci): run independent installed-consumer checks concurrently on Windows.

## [1.11.0] - 2026-11-19

- docs(release): document when the feature and release can use one reviewed PR.
- test(ci): report actual checkout identity and profile installed consumer verification phases.
- perf(test): share the installed server module across five checked-gateway runtime controls.
- perf(release): check live dependency freshness with at most four concurrent npm lookups.
- test(release): rehearse verification of the exact npm archive across two read-only workflow jobs.

## [1.10.0] - 2026-11-19

- feat(checked): generate standalone checked SOAP clients from original WSDL through the CLI and package-root API.

## [1.9.0] - 2026-11-18

- feat(checked): inherit scalar content in qualified empty complex-content extensions.
- feat(checked): validate lexical unions with additional atomic families and list-valued members.
- feat(checked): round-trip QName elements, attributes and lists as expanded names.
- feat(checked): preserve selected source annotations in generated clients, routes and OpenAPI.
- docs(coverage): record checked Part A migration behavior and link the paired evidence.

## [1.8.1] - 2026-11-18

- test(tooling): shorten routine CI while preserving installed consumer and platform verification.
- fix(release): stop preflight on failed prerequisites and direct tagging through verified merged main.
- docs: finish local verification and independent review before triggering pull request CI.

## [1.8.0] - 2026-11-18

- feat(checked): compose lexical atomic union lists with native typed equality and retained whole-list witnesses.
- feat(checked): support lexical string/decimal/boolean atomic unions with native member selection and typed fixed/default semantics.
- docs: document the implemented checked union and union-list contracts.
- docs: record atomic-union review and prepare lexical union-list support.
- docs: reconcile buffered delivery, record Escapia acceptance and prepare checked lexical atomic unions.
- test: schedule source CLI checks with bounded consumer workflows to reduce compiler contention.
- chore(deps): refresh the Vitest baseline to 5.1.1 and verify generated app dependency pins.

## [1.7.0] - 2026-11-17

- feat(checked): preserve queried SOAP endpoints and decode bounded compressed responses while retaining original wire evidence.
- feat(checked): reuse runtime credentials, mutual TLS, UsernameToken, outbound signatures and bounded NTLM in checked SOAP execution.
- feat(checked): validate declared literal SOAP headers and require explicit processing before publishing header-fault outcomes.
- feat(checked): retain metadata charset authority across portable snapshots and bootstrap legal names and cyclic graphs safely.
- fix(soap): resolve observed HTTP response bases and XML Base without changing endpoint authority or URI identity.
- fix(soap): admit checked document/literal wrapper extensions and enforce version-specific header targeting and URI/base limits.
- chore(deps): align SOAP dependency and generated application pins with the maintained patch release.

## [1.6.5] - 2026-11-16

- fix(soap): decode strict ASCII and explicitly labelled UTF-16LE/BE checked responses while preserving encoding assertion agreement.
- chore(deps): refresh TypeScript ESLint development tooling to 8.73.0.
- docs: prioritize checked completion, define legacy retirement gates and prepare encoding/envelope gap closure.

## [1.6.4] - 2026-11-15

- fix(gateway): emit typed HTTP publication pairs for strict indexed-access consumer builds.
- docs: reconcile the v1.6.3 release baseline, current coverage owners and historical roadmap guidance.

## [1.6.3] - 2026-11-15

- feat(checked): execute input-only SOAP 1.1/1.2 operations with distinct transport acknowledgements and empty gateway 202 responses.
- feat(checked): configure exact safe downstream HTTP metadata names while preserving selection, naming and validation defaults.
- docs: lead with product usage and consolidate durable upgrade guidance in the migration guide.

## [1.6.2] - 2026-11-15

- feat(checked): observe bounded selected upstream HTTP response headers and opt into namespaced gateway publication.

## [1.6.1] - 2026-11-14

- fix(compiler): preserve builtin particle identity when assessing empty anyType extensions.
- chore(deps): refresh existing XML parser and lint dependencies for release qualification.
- fix(compiler): return typed refusals for unknown WSDL and SOAP names that collide with object prototype properties.
- test(compiler): cover SOAP 1.2 action metadata and bounded shared-group preparation from the S06 gap review.
- chore(ci): refresh artifact uploads across product and research qualification and update the roadmap baseline.

## [1.6.0] - 2026-11-12

- feat(checked): validate independently pinned application-error response branches with typed HTTP 502 outcomes.

## [1.5.0] - 2026-11-12

- feat(checked): expose scoped redacted failure diagnostics and trusted original correction targets.
- feat(checked): guard declared element and attribute type corrections with original digests and expected types.
- docs(research): investigate alternate companion response branches without enabling a new runtime contract.

## [1.4.1] - 2026-11-11

- fix(openapi): emit composable checked documentation with scoped schema references.

## [1.4.0] - 2026-11-10

- fix(checked): preserve SOAP 1.1 protocol faults and inspect operations from complete checked configurations.
- feat(checked): apply external source corrections and inspect captured SOAP responses offline.

## [1.3.0] - 2026-11-10

- feat(soap): execute checked SOAP 1.2 document/literal operations with binding-isolated actions and validated faults.

- docs(release): document SOAP 1.2 adoption, preserved SOAP 1.1 runtime compatibility and owned-server evidence limits.

## [1.2.0] - 2026-11-09

- docs(release): align public documentation and agent guidance for 1.2.0, including published upgrade paths and compatibility checks.

- fix(compiler): preserve scoped types and references when generated names collide.
- feat(gateway): compose independent WSDL clients behind one API definition.
- fix(streaming): map streamed XML records to generated DTOs and preserve transport cancellation.
- docs(noaa): record ten live RPC successes and upstream GML failures for the 1.2.0 release scope.

- feat(components): execute all 12 NOAA RPC operations with native typed inputs and exact Latin1 SOAP responses.
- feat(components): execute bounded SOAP 1.1 RPC/encoded strings with owned-server NOAA LatLonListZipCode qualification.

## [1.1.8] - 2026-11-09

- chore(release): prepare the checked-generation preview with current dependencies and complete upgrade guidance.
- fix(release): recognize broad product coverage after the independent reference lane without weakening conformance checks.

- docs(agents): preserve consumer-owned app scaffolds and keep the documentation index authoritative.
- docs(testing): separate maintainer verification from legacy and checked consumer testing guidance.
- test: separate fast checks from bounded workflows and prevent competing verification runs with retained attempt logs.
- fix(components): decode declared Latin1 and BOM-marked UTF-16 metadata per resource while preserving original source bytes.

- test(verification): separate aggregate byte checks and coordinate expensive validation with concrete agent explanations.

- test(verification): compose component SOAP test cancellation and cleanup, and verify installed public declaration navigation.

- ci(test): omit the already audited reference subtree from Linux Node 24 standalone conformance.
- chore(package): omit unresolved declaration maps and unused runtime copies while retaining declarations and generation resources.
- perf(test): reuse equivalent intake dependency locks and align installed-consumer caches with hosted timing evidence.
- fix(test): compose portable and conformance command deadlines, cancellation and owned cleanup.
- fix(cli): explain checked planning refusals and actual selection choices without dumping stacks or reports unless DEBUG=wsdl-tsc is set.
- chore(validation): separate optional research from product checks while retaining independent reference, installed-consumer and platform coverage.
- chore(package): ship consumer guides and generation resources without research or contributor archives, and validate installed documentation links.
- feat(components): generate source-derived application groups with configured names across checked clients and gateways.
- feat(components): carry native facets, restricted lists and primitive-string unions through checked gateways.
- feat(components): preserve keyed mixed, namespaced and source-permitted open values through checked gateways.
- feat(components): preserve explicit nil and attributes through checked clients, HTTP schemas and gateway request/response/fault paths.
- docs(mapping): select keyed XML/JSON research contracts with scoped namespaces, attributes and explicit nil.

## [1.1.7] - 2026-11-03

- refactor(pipeline): consolidate legacy and checked component generation while preserving shipped direct-runtime clients.
- perf(pipeline): validate outputs before acquisition and reuse native metadata, mappings and lowerings within each invocation.
- feat(app): load generated source bookkeeping and accept concise optional host overrides with restrictive empty controls.
- feat(pipeline): derive explicit companion-association details through native owners while retaining declared validation scope.
- fix(assessment): distinguish component readiness from the published narrow direct-schema diagnostic contract.
- test(intake): share installed tooling while preserving independent wire, fault, offline, relocation and refusal evidence.
- docs(preview): carry forward the complete unpublished checked-generation preview with current trials and compatibility guidance.
- chore(deps): refresh Fastify and Vitest minimums and generated application pins.

## [1.1.6] - 2026-11-01

This consumed candidate remains unpublished as of the November 3 execution startup check; v1.1.7 carries its preview forward.

- ci(reference): hand copied container evidence to the host runner without widening private file permissions.

- test(gateway): observe host-policy normalization directly and return fixed JSON from its control fixture.

- docs(preview): explain opt-in checked generation, installed trials, endpoint setup, supported scope and feedback.

- fix(client): preserve simple-content response shapes, decode boolean attributes and reject conversion failures.

- fix(gateway): compile nested structured fault schemas without recursive reference resolution.

- fix(deps): patch redirect header handling and override vulnerable development glob dependencies with compatibility coverage.

- feat(pipeline): acquire checked WSDL URL dependencies automatically and derive component SOAP endpoint intent with optional restrictions.

- feat(pipeline): derive checked WSDL selections and guide missing-schema recovery through fresh native planning.

- feat(gateway): generate checked component clients and gateways for imported structured contracts with explicit companion payload views.

- feat(gateway): generate installable opt-in checked direct gateways with independent HTTP/SOAP validation.

- test(readiness): pin authentic NOAA WSDL evidence and native encoding refusal.

## [1.1.5] - 2026-10-30

- fix(deps): refresh transitive HTTP and URI dependencies to resolve current security advisories.

- feat(client): add a versioned package-root runtime binding for checked direct clients.

- refactor(runtime): keep profiling quotas out of normal direct-client execution.

- feat(client): add an internal native-plan checked TypeScript SOAP client with isolated installed-consumer qualification.

- feat(compiler): reconstruct portable direct sources with fresh native authority and fail-closed compatibility.

- feat(compiler): add bounded internal direct SOAP 1.1 loopback exchanges with original response bytes and typed declared faults.

- feat(compiler): add authenticated direct XML codecs with bounded parsing and normalized byte round trips.

- feat(compiler): validate direct payload scalars and reconstruct fresh application values through source-owned mappings.

- fix(compiler): refuse callable payload metadata before inspecting its properties.
- feat(compiler): match authenticated direct payload structure with ordered unassessed scalar duties.

- feat(compiler): select authenticated direct-operation schema roots with explicit binding semantics and no runtime admission.

- feat(readiness): add a pinned WSDL inventory and measured checked-client entry packet.

- feat(assessment): add source-only diagnostic API/CLI with qualified direct evidence and explicit inconclusive duties.

- test(re01): reconstruct a supplied private observer island and pin the remaining erasure and catalogue proof gates.

- test(re01): distinguish isolated-reader pruning from globally observed TYPE dependencies in research.

- feat(re01): qualify original named-group readers and normalize staged BODY observations in research.

- feat(re01): reconstruct lawful staged research roots and retain private support through automatic child completion.

- feat(re01): recognize compatible ambient schemas and prove private construction with inherited HEAD readers.

- feat(re01): construct private Boolean and retained LIST choices with complete native research evidence.
- feat(re01): discover native obligations and automatically complete qualified research evidence forests.
- feat(re01): derive anchored ITEM templates and check their fresh-child continuation in complete native evidence.
- fix(re01): select genuine finite LIST enum stocks through inherited pattern and length restrictions.
- feat(re01): construct input-derived first-enum LIST cohorts with native ordinary consumers and evidence.
- chore(reference): persist bounded environment-enforcement progress and calibrate Windows qualification time to measured workloads.

- feat(re01): construct exact CURRENT endpoint admission words and replay input-derived inherited ordinary/scalar assignments.

- docs(re01): derive grounded binary WORD bounds and delimit the joint constructor still required for complete decisions.

- test(re01): verify a free-parent QName proxy batch switches LIST selection without stealing BASE64 funding.

- fix(re01): include active legacy scalar predicates in restriction containment while preserving public facet metadata.

- fix(re01): qualify enum values against their introducing base while allowing inactive values after item narrowing.

- fix(re01): check retained enumeration containment in the datatype context while preserving genuine new-member qualification.

- docs(re01): derive conditional scalar constructor width with native LIST predecessor replay and preserve the fixed-clear counterexample.

- fix(re01): assess RAW simple-content value properties at their explicit simple datatype while retaining genuine formation duties.

- fix(re01): read untouched SOURCE simple-content values with exact scalar support and without surplus facade construction.

- docs(re01): derive conditional scalar history bounds from a closed palette and protected interface.

- fix(re01): check mixed value properties without promoting property-only types to full construction.

- docs(re01): bound qualified paired LIST histories and free restriction portfolios while proving one root needs a new scalar function.

- fix(scalar): use effective SOURCE union members consistently in nominal relations and current RAW inheritance.

- docs(re01): reconstruct qualified helper forests and regular scalar blockers while keeping general bounds open.

- docs(re01): synthesize one qualified atomic observation guard and verify its IEEE enum certificate.

- docs(re01): establish first-mode atomic contraction and delimit mixed list/union coverage obligations.

- docs(re01): distinguish inherited scalar identity from private arithmetic support and prove scoped singleton reissue.

- fix(re01): preserve scalar prerequisites through aggregate particle matching and discharge exact mixed-base emptiability.

- docs(re01): prove scoped scalar capacity and duration bounds while preserving the dynamic bootstrap gap.

- test(re01): distinguish LIST preparation and enum qualification from actual UNION image obligations.

- feat(scalar): import authenticated builtin pattern components alongside actual immediate-base retention.

- test(re01): check ordered UNION activation shields and record scoped scalar reconstruction and conditional termination.

- feat(re01): reissue donor-new model groups with mapped local types and preserved group scope.

- fix(scalar): preserve empty QName and NOTATION inverses under actual namespace bindings.

- feat(re01): derive private-alias endpoint word capacities from authenticated current scalar inputs.

- fix(scalar): qualify retained components with derived LIST items and UNION members through ordinary F2.

- fix(scalar): retain complete formed facet inventories and qualify new bound sets through ordinary F2.

- fix(re01): borrow authenticated source ur-type wildcards inside new registered particle constructions.

- fix(scalar): retain formed atomic GSC1 facet components while adding new constraints.

- test(re01): construct canonical nominal banks with complete inherited-root and required-child controls.

- test(re01): reissue selected ordinary prototypes with shared identities and complete required-child controls.

- fix(scalar): admit checked new enumeration components alongside authenticated retained facets.

- test(re01): preserve a complete future-only middle allocation control and state the remaining first-demand proof gap.

- fix(re01): recognize fixed-value reflexivity for one authentic declaration while retaining complete scalar validity checks.

- test(re01): qualify native joint arithmetic constraints and distinguish the fixed-input reconstruction problem.

- docs(re01): identify the missing input-bounded reconstruction interface before general implementation.

- docs(re01): record fixed ROOT profile bounds, all-born name projection and a scoped homogeneous-game cutoff.

- docs(re01): record qualified ROOT word operations and private-R producers with conditional finite-game bounds.

- test(re01): verify shared private R suffixes with complete contextual evidence and entered-block contrasts.

- docs(re01): record covered common-payload recooks and scoped SOURCE reserve children.

- docs(re01): record input-relative initial payloads and the qualified exposed-owner bound.

- docs(re01): record per-event FIELD and nominal constraints with scoped HEAD joins and literal particle palettes.

- test(re01): distinguish safe dead-cell reconstruction from nullable ambiguity and record scoped particle compilers.

- docs(re01): record joint initial-payload constraints and scoped fixed-prefix and private-name reductions.

- test(re01): verify complete SOURCE GROUP helper reconstruction in empty and required-prefix families.

- docs(re01): record SOURCE base geometry and conditional opening declaration bounds.

- fix(re01): check original schema identity constraints and authenticate first-born declaration reuse.

- docs(re01): preserve conditional whole-export, observer and all-complex ALL reconstruction.

- docs(re01): reconstruct qualified extension exports and defer optional helper branches at original events.

- test(re01): preserve complete source-scope reconstruction and required original branches with conditional selector bounds.

- test(re01): preserve complete scoped-template copies without assuming full validity of their original templates.

- fix(scalar): retain authenticated source decimal-union components and record conditional finite support interfaces.

- fix(scalar): retain authenticated source QName facet components with current-context value and map checks.

- test(re01): preserve transient head fallbacks and direct-head reconstruction with conditional helper bounds.

- test(re01): preserve necessary input-copy roles and guarded common-content reconstruction.

- fix(research): retain authenticated current SOURCE facets in qualified atomic restrictions and record conditional observer bounds.

- fix(scalar): exclude discarded source facet components from current property and retention checks while preserving replay history.

- feat(re01): retain authentic immediate-base facet components with current-context replay and explicit unsupported combinations.

- fix(scalar): prove containment for empty main pattern intersections without strengthening whitespace rules.

- fix(scalar): keep caller facet hints out of internal identity evidence.

- fix(scalar): distinguish retained enumeration components from new immediate-base introductions.

- fix(scalar): preserve inherited exact facet identities without skipping current-context value and formation checks.

- docs(re01): derive bounded shared endpoint witnesses and retain complete scalar construction obligations.

- fix(re01): represent abstract particle wildcard namespace properties with immutable inheritance and correct empty-alphabet occurrence analysis.

- test(re01): qualify private copy and helper-bundle reconstruction with complete contextual evidence and guarded value/name projections.

- test(re01): qualify private-member and exact-B module reductions with complete contextual evidence.

- test(re01): preserve nominal helper paths during complete payload reconstruction.

- fix(particle): compare fixed element constraints through assessed declaration values.

- test(re01): preserve complete contextual evidence while rebuilding unobserved helper contents jointly.

- fix(re01): allocate injective fresh and private identities while preserving source sharing and complete contextual checks.

- fix(re01): qualify NOTATION constituents and establish guarded finite-content and recursive-helper reconstruction results.

- fix(re01): remove newly empty optional comparison groups and qualify guarded helper reconstruction and numeric bounds.

- fix(re01): preserve original particle identities in raw candidates and qualify fresh-target final-record selection.

- test(re01): verify first-birth helper reconstruction and joint original-type anchoring with complete contextual roots.

- fix(re01): reject source-only original records as hypothetical components while retaining legal fresh declarations.

- fix(re01): check retained original construction inputs and compositor incidences without installing representation-only roots or promoting suppressed source items.

- fix(re01): read guarded original scope properties in the current context without installing synthetic validity roots.

- fix(re01): forward scalar and mixed-content prerequisites from particle extension to their exact construction owners.

- fix(re01): compare scalar and complex component properties without manufacturing full type-validity duties.

- fix(re01): compare complete scope properties without importing unrelated type-validity roots.

- fix(re01): reify untouched original complex properties in nested candidates while preserving correspondence and fresh roots.

- fix(re01): preserve identity without widening validity roots and define the founded contextual research route.

- test(re01): execute the semantic bridge audit and distinguish immutable anchors with authenticated contextual proofs.

- docs(re01): prepare the next semantic investigation with source, review and outcome gates.

- docs(re01): prove global formal-model nonentailment and delimit algorithm applicability for renewing helpers.

- test(re01): refute an unconditional exact-vacuous extension ground with a complete stable-membership contrast.

- test(re01): expose renewing helper duties and separate finite evidence from local productivity.

- fix(re01): qualify owned inline element types and delimit copied-prefix transport with complete witnesses.

- feat(re01): recognize inherited-consumer obstruction for every nonempty finite flat optional-local prefix.

- feat(re01): recognize a sufficient inherited-consumer obstruction in research without activating general negatives.

- test(re01): prove fixed-parent complete-child nonexistence despite arbitrary permitted finite additions.

- test(re01): prove one mandatory restriction consumer under structural membership preservation and retain its failing child contrast.

- test(re01): prove optional retained-head reconstruction with recursive content closure and complete contextual evidence.

- test(re01): extend live-forest reconstruction to one direct declared-type affiliation with exact path/final conditions.

- test(re01): prove simultaneous live-intermediate and finite-helper-forest reconstruction with complete contextual evidence.

- test(re01): derive meaningful-prefix particle capacities and delimit contextual tail replacement with complete restoration evidence.

- test(re01): prove exact optional-wildcard-suffix reconstruction with preserved identities and complete contextual evidence.

- test(re01): extend identity-preserving reconstruction to one abstract affiliation bridge with complete contextual evidence.

- test(re01): prove identity-preserving detached-particle reconstruction with complete contextual evidence in the nonrecursive helper template.

- test(re01): audit identity exclusions and expose retained-particle EDC failure in identity-preserving reconstruction.

- test(re01): delimit simultaneous scoped-helper reconstruction with checked identities and complete contextual evidence.

- test(re01): refute automatic particle privacy through a retained scoped helper owner after canonical/raw replacement.

- test(re01): prove private helper-particle replacement into copied-B with complete original and alternative controls.

- test(re01): prove simultaneous empty-helper replacement within the copied-B template with complete contextual controls.

- test(re01): preserve exact helper roles and reconstruct simultaneous copied-content forests with complete contextual evidence.

- test(re01): retain mixed-method helper roles with complete contextual evidence and distinguish child reconstruction from membership signatures.

- test(re01): establish fresh-complex named mapping conditions and refute nonprimitive-helper elimination with complete contextual evidence.

- feat(re01): prove a scoped fresh-affiliate ancestry obstruction and preserve parent-context predicate countercontrols.

- fix(compiler): complete scalar containment and typed membership across atomic, list and ordered union values with measured budgets.

- fix(compiler): compare exact pattern and scalar properties with preserved inheritance, fixed-value duties and evidence-qualified containment.

- fix(re01): recheck inherited fresh helpers and verify primitive identity roots with complete actual obligations.

- perf(compiler): calibrate the shared work default from measured workloads while retaining explicit regression limits.

- perf(compiler): reuse context-local type and scalar receipts while preserving finite evidence and budget checks.

- fix(compiler): keep shared facet operands in their owning scalar domain and inherited constraint layer.

- feat(compiler): preserve exact facet component sets and supplied annotation evidence across scalar contexts.

- perf(compiler): reuse authenticated immutable source and graph handles during request preparation.

- fix(compiler): preserve finite lexical witnesses before heuristic character-class search.

- fix(compiler): produce checked lexical witnesses for explicit pattern classes and unbounded repetitions.

- fix(compiler): preserve original scalar identities and facet properties across hypothetical contexts and finite evidence.

- fix(compiler): apply selected raw attribute, implicit particle order and generated scalar rules with exact facet preservation.

- feat(compiler): share source datatype assessment, check exact builtin facets and reuse attribute facts with complete evidence.

- fix(compiler): check typed facet base membership and private notation and source properties while preserving public defaults.

- feat(compiler): share internal schema contexts and local semantic rules, retain original attribute evidence, and measure provenance preparation.

- test(content-model): execute RE01 affiliation contrasts and isolate research models with explicit dependency accounting.

- test(content-model): enforce literal RE01 context preservation and synthesize fresh attribute helpers with qualified limits.

- test(content-model): distinguish literal RE01 attribute constructions from source inheritance and specify preserved-context checking.

- test(content-model): compare RE01 construction methods and deliver a reviewed identity, context and witness-domain decision packet.

- test(content-model): expose RE01 ambient, blocking and AU witness-domain obstructions with independent source controls.

- test(content-model): implement the bounded RE01 research resolver with explicit predicate qualification and endpoint correspondence.

- docs(content-model): specify RE01 hypothetical contexts and implementation handoff with retained-substitution controls.

- test(content-model): add bounded RE01 incidence certificates and source, particle and recursive endpoint contrasts for the remaining witness proof.

- fix(tooling): keep environment-derived bootstrap arguments out of qualification logs.

- chore(tooling): replace operational Python with strict TypeScript reference and research checks under NT-CONT-01.

- test(content-model): add independent S06 research, selected attribute/wildcard/calendar contracts and bounded prototypes.

- feat(compiler): add exact particle analysis for internal faithful models while preserving legacy defaults.

- feat(compiler): resolve reusable schema semantics with immutable derivation composition and structural companion reuse.

- feat(compiler): persist versioned semantic catalogs with deterministic validation and explicit legacy compatibility routing.

- feat(compiler): retain immutable schema declarations, ordered particles, exact bounds and contextual references internally.

- feat(loader): bound policy-controlled schema fetching and cache interpretations by namespace and base-URI context.

- feat(loader): retain ordered XML syntax, scoped namespaces and source provenance for the internal faithful compiler.

- test(content-model): establish reviewed architecture contracts and executable SOAP/gateway feasibility evidence.

- docs(content-model): reconcile shipped occurrence fixes and qualify a corrected XSD validator pin for the S02 handoff
- test(conformance): qualify the bounded content-model baseline with independent offline XSD evidence and assigned limits
- docs(roadmap): refresh the published baseline and link the current content-model backlog and historical 1.0 plan

## [1.1.4] - 2026-10-09

- fix(client): use named SOAP runtime imports and explicit type-only imports in generated clients
- test(client): typecheck integration tests and run compiled-client coverage in Node 26 CI

## [1.1.3] - 2026-10-08

- fix(deps): refresh compatible transitive dependencies to address HTTP, URI, brace expansion, and source map advisories
- chore(deps): update runtime and development dependency floors and generated app pins while retaining TypeScript 6
- chore(node): align the development Node pin with the supported Node 24 floor

## [1.1.2] - 2026-09-25

- fix(client): normalize singleton SOAP responses for repeated elements
- docs(release): assign draft preparation and cleanup to agents and publication to the maintainer

## [1.1.1] - 2026-09-25

This candidate was abandoned before publication because singleton SOAP responses violated generated array contracts.

- fix(compiler): preserve wrapping sequence occurrence bounds on element particles
- chore(deps): refresh soap and Vitest patch floors and generated app soap pins

## [1.1.0] - 2026-09-22

- feat(generation): add automatic TypeScript ESLint preambles and document generated-path exclusions for restrictive lint policies

## [1.0.7] - 2026-09-22

- fix(deps): update XML, URI, and OpenAPI parsing dependencies for upstream security fixes
- chore(deps): refresh runtime, development, and generated app dependency floors
- chore(deps): update Vitest to 5.0.1
- fix(test): read generated Vitest reports from the reporter output file
- test(stream): wait for readable cleanup after cancellation on Node 26

## [1.0.6] - 2026-08-29

- fix(deps): update Fastify to 5.12.1 to remediate current security advisories
- chore(deps): update Vitest to 4.1.11
- chore(deps): refresh `fast-xml-parser`, `js-yaml`, `soap`, and `@types/node` minimums
- chore(app): refresh generated app pins for Fastify, `soap`, and `@types/node`

## [1.0.5] - 2026-08-16

- feat(agent-skill): add deterministic checksums, provenance, downloaded-asset verification, and consumer smoke evidence
- fix(agent-skill): replace forced skill installations exactly without changing host configuration
- fix(deps): refresh maintained dependency floors and remediate current transitive vulnerability alerts

## [1.0.4] - 2026-07-24

- fix(deps): update vulnerable XML, HTTP, routing, URI, and YAML dependencies
- docs(security): align reporting guidance with Node 24 and private vulnerability reporting
- chore(ci): upgrade GitHub workflows to `actions/setup-node` v7
- chore(deps): refresh `soap` and `tsx` while retaining TypeScript 6 compatibility
- chore(dependabot): defer TypeScript 7 until compiler API migration

## [1.0.3] - 2026-07-14

- This release candidate was abandoned before publication. Its planned changes are included in v1.0.4.

## [1.0.2] - 2026-07-12

- fix(release): retire abandoned drafts only after immutable marker verification
- docs(release): preserve the complete stable 1.0 contract in corrective release notes

## [1.0.1] - 2026-07-12

- fix(release): accept npm 11 and npm 12 package manifests during publication validation
- ci(release): pin the tested npm version and publish packages only to npmjs
- chore(release): remove the legacy GitHub Packages distribution
- docs(release): document npmjs as the sole package registry

## [1.0.0] - 2026-07-12

- ci(release): block draft and package publication for permanently abandoned candidates
- docs(migration): define the stable 1.0 contract and accepted capability limitations
- fix(agent-skill): align consumer Node guidance with the supported Node 24 floor
- docs(roadmap): move the completed contract audit into 1.0 release-candidate preparation

## [0.40.1] - 2026-07-12

- test(conformance): add stage-specific commands and visible progress for long-running capability evidence
- docs(agent): document conformance duration, timeout, and stall-diagnosis expectations
- docs(roadmap): accept the current capability boundaries for 1.0 and defer the WSDL inspector

## [0.40.0] - 2026-07-12

- chore(deps): refresh `fast-xml-parser`, `@types/node`, Fastify, and Vitest minimums while retaining TypeScript 6 compatibility
- chore(app): refresh generated app pins for Fastify and `@types/node`
- fix(cli): align catalog path help with explicit co-located outputs
- chore(tmp): isolate smoke cleanup from caches and other automation workspaces
- fix(test): align release preflight helper declarations with IDE type analysis
- docs(output): adopt git-ignored `.generated/` paths for consumer examples
- docs(release): define one final-candidate preflight before the release commit
- docs(roadmap): align 1.0 readiness docs with the `0.40.0` dependency refresh

## [0.39.0] - 2026-07-04

- refactor(generator): avoid duplicated generated gateway metadata literals
- chore(ide): resolve PhpStorm inspection warnings in release scripts and tests
- docs: polish Markdown and consumer guidance wording

## [0.38.0] - 2026-07-04

- chore(deps): bump `js-yaml`, `fastify`, `@types/node`, and `tsx` minimums
- chore(app): bump generated app pins for `fastify`, `@types/node`, and `tsx`
- docs(roadmap): align 1.0 readiness docs with the `0.38.0` dependency refresh

## [0.37.0] - 2026-06-26

- ci(release): replace post-release full CI with a targeted publish check
- docs(roadmap): align 1.0 roadmap status with the `0.36.0` wildcard-bag release

## [0.36.0] - 2026-06-26

- feat(xsd): emit `xs:anyAttribute` wildcard bags in generated contracts
- ci(github): split fast hosted checks from the full local release gate
- docs(roadmap): add `xs:anyAttribute` wildcard bag implementation plan
- docs(roadmap): align 1.0 readiness docs with the 0.35.0 baseline
- docs(release): clarify single-pass release preflight usage

## [0.35.0] - 2026-06-26

- chore(test): organize repository temporary outputs under classified `tmp/` subfolders
- chore(node): raise the supported engine floor to Node 24 with Node 26 CI coverage
- test(conformance): add baseline WSDL and XSD support evidence across generated stages

## [0.34.0] - 2026-06-26

- test(release): add a preflight conformance gate wiring check
- docs(testing): document focused conformance verification
- docs(roadmap): move the conformance plan to release-candidate readiness

## [0.33.0] - 2026-06-26

- fix(app): emit scaffold tsconfig roots that cover generated sibling artifacts
- fix(test): generate mock values for alias-backed request properties
- test(conformance): add generated-test and app evidence for WSDL capability rows
- docs(roadmap): move the conformance plan to release-gate readiness

## [0.32.0] - 2026-06-26

- docs(roadmap): make the gateway conformance slice implementation-ready
- test(conformance): add gateway runtime evidence for WSDL capability rows

## [0.31.0] - 2026-06-26

- docs(roadmap): align the next conformance slice with the shipped compile matrix
- feat(compiler): add diagnostics for abstract, substitution, and attachment patterns
- test(conformance): add client and OpenAPI evidence for WSDL capability rows

## [0.30.3] - 2026-06-26

- docs(agent): require release preflight before pushing release tags
- feat(compiler): support simple `xs:union` aliases
- test(conformance): generate the public support matrix from the capability registry

## [0.30.2] - 2026-06-26

- docs(conventions): document taxonomy-based fixture path organization
- feat(compiler): retain `xs:anyAttribute` wildcard metadata
- test(conformance): add Phase 1 capability registry and fixtures

## [0.30.1] - 2026-06-26

- docs(roadmap): align 1.0 readiness docs with the current release state
- docs(supported-patterns): clarify `xs:any` wildcard metadata scope
- docs(agent): document optional IDE MCP routing for public contributors
- chore(deps-dev): bump `@types/node` to 26.0.1
- chore(app): bump generated app pin for `@types/node` to 26.0.1

## [0.30.0] - 2026-06-24

- chore(ci): bump `actions/checkout` from 6 to 7
- chore(deps): bump `js-yaml` to 5.1.0
- chore(deps): bump `fast-xml-parser` to 5.9.3
- chore(deps-dev): bump `@types/node` to 26.0.0
- chore(app): bump generated app pin for `@types/node` to 26.0.0

## [0.29.0] - 2026-06-16

- docs(roadmap): refresh 1.0 readiness after the JSON array streaming release
- docs(roadmap): define the 1.0 capability conformance framework
- chore(deps): bump root dependency minimums for `fast-xml-parser`, `fastify-plugin`, `@types/node`, and `vitest`
- chore(deps): refresh lockfile security updates for `esbuild`, `form-data`, and `hasown`
- chore(app): bump generated app pins for `fastify-plugin` and `@types/node`

## [0.28.0] - 2026-06-01

- feat(stream): implement JSON array streaming for stream-configured operations

## [0.27.0] - 2026-06-01

- fix(test): avoid reflected request bodies in Fastify schema probes

## [0.26.0] - 2026-06-01

- docs(cli): document choice union mode across release surfaces
- docs(roadmap): close the choice union mode slice for 0.26.0
- test(cli): guard choice-mode CLI documentation scope
- chore(deps-dev): bump Vitest to 4.1.8
- docs(agent-skill): include choice union guidance in the release skill
- docs(agent): record TypeScript test diagnostic handling
- fix(test): type the docs validator unit test project
- feat(test): reject missing required choice branches in generated tests
- feat(test): generate choice-aware union-mode gateway fixtures
- feat(openapi): emit choice branch constraints in union mode
- feat(client): emit TypeScript choice branch unions in union mode
- feat(compiler): retain choice group metadata for union mode
- docs(release): clarify patch and minor version target rules
- test(gateway): document Fastify schema compatibility for 1.0 planning

## [0.25.2] - 2026-06-01

- docs(cli): align CLI reference flags with the public command surface
- docs(roadmap): add 1.0 readiness roadmap and implementation slice plans
- fix(release): preserve newer dependency pins when npm latest points backward

## [0.25.0] - 2026-05-29

- fix(security): harden release preflight and generated gateway runtime scans

## [0.24.0] - 2026-05-29

- chore(release): add `npm run release:preflight` local verification script
- fix(gateway): omit unused concrete client imports from generated plugin wrappers
- fix(release): normalize generated example comparison in release preflight

## [0.23.0] - 2026-05-26

- chore(docs): add portable Markdown link and TypeScript fence validation
- docs(gateway): document inbound gateway enforcement extension points

## [0.22.0] - 2026-05-26

- chore(release): render draft release bodies from validated release note subtitles
- docs(release): describe release validation as consumer-facing outcomes
- docs(agent-skill): surface the release skill artifact in consumer and contributor docs
- chore(deps): bump root dependency pins for `@types/node`, `soap`, `tsx`, and `vitest`
- chore(app): bump generated app pins for `@types/node`, `soap`, and `tsx`

## [0.21.0] - 2026-05-19

- feat(agent-skill): add drift-controlled release skill artifact for consumer-project agents

## [0.20.0] - 2026-05-19

- chore(deps): bump root and generated app dependency minimums for `@types/node`, `soap`, and `tsx`
- chore(release): add tag-driven GitHub draft release notes workflow

## [0.19.2] - 2026-05-13

- fix(security): remove polynomial edge-trim regexes from name sanitizers

## [0.19.1] - 2026-05-12

- docs(roadmap): refresh current priorities and repository health guidance for 0.19.1

## [0.19.0] - 2026-05-12

- feat(security): add shared gateway and upstream SOAP security config with OpenAPI and app scaffold integration
- fix(docs): make Markdown links and TypeScript snippets resolve cleanly under IDE inspections

## [0.18.0] - 2026-05-12

- chore(deps): add `npm run maint:deps` for root and generated app dependency maintenance
- chore(deps): bump root and generated app dependency minimums to current latest versions

## [0.17.0] - 2026-04-20

- feat(stream): opt-in streamable SOAP responses via `--stream-config` (ADR-002) — client emits `StreamOperationResponse<T>` with an async-iterable `records` field, OpenAPI declares `application/x-ndjson` with `x-wsdl-tsc-stream` item schema, Fastify gateway serves NDJSON with backpressure
- feat(compiler): retain `xs:any` wildcard particles on compiled types instead of silently dropping them; fail loudly on stream-config references to unknown operations
- feat(compiler): companion-catalog shape resolver copies reachable record-type graphs with structural-equality name-collision checks
- feat(runtime): SAX-driven `parseRecords` and backpressure-aware `toNdjson` runtimes; saxes promoted from devDependency to runtime dependency
- chore(app): include `saxes ^6.0.0` in the generated app's dependencies so stream-enabled consumers install the SAX parser out of the box
- feat(test): generated mock clients yield async-iterable records for stream operations; generated happy-path tests assert NDJSON content-type and parseable records
- docs: document the streaming surface across start-here, output-anatomy, generated-code, api-reference, concepts, architecture, production, troubleshooting, migration, migration-playbook, ROADMAP, AGENTS; add root README streaming bullets and comparison matrix row
- docs(cli-reference): clarify `--stream-config` is accepted on compile/client/pipeline only
- docs(adr-002): add implementation notes capturing CLI and programmatic-API scope divergences, saxes promotion, and reserved `json-array` format

## [0.16.2] - 2026-04-20

- docs: add proposed architecture for streamable SOAP-to-JSON gateway responses

## [0.16.1] - 2026-04-20

- fix(test): preserve generated mock client override separator

## [0.16.0] - 2026-04-20

- fix(client): avoid duplicate enum declarations for same-name simple type elements
- feat(compiler): report same-name simple type element reuse as a catalog diagnostic note
- docs: document same-name simple type element alias behavior
- chore(deps): bump root and generated app pins to fast-xml-parser 5.7.1, fastify 5.8.5, soap 1.9.1, and typescript 6.0.3

## [0.15.2] - 2026-04-13

- chore(deps): refresh lockfile to axios 1.15.0 and fast-xml-parser 5.5.10
- chore(deps-dev): refresh lockfile to @types/node 25.5.2 and vite 8.0.5
- chore(app): bump generated app scaffold and repo pins to fastify 5.8.4 and @types/node 25.6.0

## [0.15.1] - 2026-04-02

- docs(readme): restructure README around pain-first positioning with goal-based entry paths and comparison section
- docs: add start-here guide for evaluators with per-goal quickstarts
- docs: add migration playbook for end-to-end SOAP modernization workflow
- docs: add supported patterns page with codebase-verified WSDL/XSD feature coverage
- docs: add output anatomy page describing all generated files
- docs: reorganize documentation index into evaluate/adopt/operate/extend journey
- docs(roadmap): update ROADMAP.md to reflect 0.15.x as current with 0.12-0.15 highlights
- chore(meta): update npm description to migration-focused wording and add keywords
- fix(docs): replace vendor-specific JSDoc examples in gateway helpers with generic WeatherService names

## [0.15.0] - 2026-04-02

- fix(build): add explicit `types: ["node"]` to tsconfig for TypeScript 6.0 compatibility
- fix(build): add type annotations to implicit-any callback parameters in gateway schema emitter
- fix(build): use relative path in smoke tsconfig `paths` to remove deprecated `baseUrl` dependency
- feat(app): add `@types/node` to generated app scaffold devDependencies
- feat(app): add `types: ["node"]` to generated app scaffold tsconfig for TypeScript 6.0 forward-compatibility
- chore(deps-dev): bump typescript to 6.0.2
- chore(app): bump generated app scaffold dependency lower bounds to fastify 5.8.4 and typescript 6.0.2

## [0.14.2] - 2026-03-21

- chore(deps): bump fast-xml-parser minimum to 5.5.8

## [0.14.1] - 2026-03-14

- chore(deps): bump soap to 1.8.0 and fast-xml-parser to 5.5.5
- chore(deps-dev): bump @types/node to 25.5.0, fastify to 5.8.2, and vitest to 4.1.0
- chore(app): update generated app scaffold dependency lower bounds to fastify 5.8.2 and soap 1.8.0

## [0.14.0] - 2026-03-04

- feat(catalog): add optional `wsdlDocs` metadata for WSDL bindings, messages, parts, services, and ports
- feat(openapi): derive operation `summary` from WSDL documentation first sentence with `ops.json` override precedence
- feat(gateway): propagate OpenAPI operation summary and description into generated gateway route header comments
- feat(test): add operation documentation hints to generated gateway route tests
- test(unit): extend documentation propagation coverage for `wsdlDocs`, OpenAPI summary precedence, and gateway route comments
- docs: document extended docs-flow propagation into catalog `wsdlDocs`, OpenAPI summaries, gateway routes, and generated tests

## [0.13.0] - 2026-03-04

- feat(docs-flow): propagate WSDL/XSD documentation into catalog metadata, generated TypeScript comments, and OpenAPI descriptions
- test(unit): add WSDL/XSD documentation propagation coverage for catalog, client/types/operations emitters, and OpenAPI description overrides
- docs: document source documentation comment propagation in generated code and catalog concepts
- docs: align updated documentation formatting with Markdown rules by removing bold emphasis patterns

## [0.12.0] - 2026-03-04

- chore(deps): bump soap to 1.7.1
- chore(deps): bump fast-xml-parser to 5.4.2
- chore(deps-dev): bump @types/node to 25.3.3
- chore(deps-dev): bump fastify to 5.7.4
- chore(deps-dev): bump rimraf to 6.1.3
- chore(deps-dev): bump typescript to 5.9.3

## [0.11.6] - 2026-02-18

- chore: suppress unused-parameter IDE warnings in test emitters and replace `as any` casts with typed alternatives in tests
- fix(test): include XML attribute fields in generated mock payloads via `attrType` catalog metadata
- fix(test): flatten array-wrapper request payloads to match OpenAPI schema format
- fix(test): detect enum types and generate valid mock values in `generateMockPrimitive()`
- fix(test): use `defineProject()` from vitest/config in generated vitest.config.ts
- fix(gateway): recurse into array items in generated `unwrapArrayWrappers()` runtime function
- fix(gateway): skip response schema when `$ref` graph exceeds fast-json-stringify depth limit (150 unique refs)
- refactor(util): extract shared `detectArrayWrappers()`, `detectChildrenTypes()`, and `flattenMockPayload()` to `src/util/catalogMeta.ts`
- chore(deps): update soap lower bound to 1.7.1 in generated app scaffold

## [0.11.5] - 2026-02-18

- fix(test): ensure `tmp/` directory exists before `mkdtempSync` in integration test (fixes CI ENOENT)

## [0.11.2] - 2026-02-18

- feat(cli): add `--test-dir` and `--force-test` flags to generate Vitest test suite for gateway artifacts
- feat(test): generate mock client, test app helper, route/error/envelope/validation/runtime tests from catalog metadata
- feat(test): skip-if-exists for generated test files with `--force-test` override
- refactor(util): extract shared `computeRelativeImport()` and `getImportExtension()` to `src/util/imports.ts`
- docs: add generated test suite section to testing guide and CLI reference

## [0.11.1] - 2026-02-18

- fix(gateway): wrap classifyError() details as object for 400/503/504 to fix FST_ERR_FAILED_ERROR_SERIALIZATION
- docs: add Vitest verification step and package-lock.json bump to release workflow in copilot-instructions.md

## [0.11.0] - 2026-02-18

- feat: add Vitest test infrastructure with unit, snapshot, and integration test suites (200 tests)
- feat(client): extract typed operations interface (`operations.ts`) for mock-friendly dependency injection
- feat(gateway): generate `unwrapArrayWrappers()` in runtime.ts to bridge flattened OpenAPI array schemas with SOAP wrapper objects
- feat(cli): add `--openapi-flatten-array-wrappers` flag on openapi, gateway, and pipeline subcommands (default true)
- feat: add structured `WsdlCompilationError` with element/namespace context and `toUserMessage()` formatting
- test: add unit tests for casing, primitives, tools, errors, and schema-type alignment
- test: add snapshot tests capturing full pipeline output as baselines
- test: add integration tests for gateway routes via Fastify inject with mock SOAP clients
- test: add integration tests for both `flattenArrayWrappers: true` and `false` modes
- docs: add testing guide, update CLI reference, concepts, and generated-code documentation
- docs: align instruction file hierarchy and add `.github/instructions` reference to copilot-instructions.md

## [0.10.4] - 2026-02-18
- fix(app): use host option in OpenAPI servers URL rewrite instead of hardcoding localhost
- feat(cli): add --app-host, --app-port, --app-prefix flags to pipeline command
- docs: add App Scaffold Flags section to CLI reference and clarify --openapi-servers default
- test: add --port 8080 to smoke:app to exercise URL rewrite with non-default port
- fix(app): rewrite OpenAPI servers array in app scaffold to match configured localhost port
- test: remove explicit --openapi-servers from smoke:pipeline to exercise --init-app default
- docs: add typed route handler examples to generated-code.md and update gateway-guide.md
- docs: update ROADMAP.md to reflect 0.10.x series as current

## [0.10.3] - 2026-02-18
- feat(app): generate TypeScript scaffold (server.ts, config.ts) instead of JavaScript for full type safety
- feat(app): generate package.json and tsconfig.json for immediate out-of-box usage
- feat(app): add skip-if-exists overwrite protection for scaffold files (use --force-init to override)
- feat(app): add OPENAPI_SERVER_URL env var for runtime OpenAPI server URL override
- feat(app): resolve WSDL_SOURCE path relative to app directory; URL sources get fallback defaults
- feat(cli): add --init-app and --force-init flags; deprecate --generate-app as hidden alias
- feat(cli): default --openapi-servers to http://localhost:3000 when scaffolding with --init-app
- docs(examples): rename examples/openapi/ to examples/config/; add typescript-project, fastify-gateway, and CI/CD examples
- docs: update CLI reference, gateway guide, README, and architecture docs for new app scaffold
- chore(deps): bump dependency lower bounds to current latest (fastify 5.7.4, soap 1.6.5, typescript 5.9.3)

## [0.10.2] - 2026-02-18
- docs: add docs/README.md and docs/AGENTS.md for documentation directory index and agent instructions
- docs: clarify instruction file hierarchy (copilot-instructions.md > AGENTS.md > vendor-specific files) across all agent instruction files

## [0.10.1] - 2026-02-17
- docs: update community docs, add migration guide, and fix package metadata
- docs: add AI agent instruction files (AGENTS.md) and llms.txt for LLM discovery
- docs: restructure README as gateway to docs/ directory with CLI reference, examples, and migration guide
- docs(examples): add generated output samples and directory guide
- docs: align agent instruction files with v0.10.0 gateway capabilities and Markdown rules
- chore(deps): update glob and minimatch dependencies

## [0.10.0] - 2026-02-17
- fix(gateway): use concrete client class type in plugin options interface instead of generic index signature
- fix(gateway): consolidate PascalCase functions — replace gateway-local `pascalCase()` with canonical `pascal()` from tools.ts to preserve underscores per v0.2.3 design
- feat(gateway): generate named operations interface (`${ClassName}Operations`) for Fastify decorator type with method autocomplete
- feat(gateway): emit `_typecheck.ts` fixture to catch plugin-client type divergence at build time
- fix(gateway): add `pluginImportPath` to `ClientMeta` for correct import depth from plugin.ts to client module
- feat(gateway): add typed route handlers — `import type` for request types and `fastify.route<{ Body: T }>()` generics in generated route files
- feat(gateway): use concrete client class for Fastify decorator type augmentation instead of operations interface — enables fully typed method returns
- fix(gateway): remove `as any` cast from `fastify.decorate()` call — concrete class is directly assignable now
- docs(roadmap): rewrite ROADMAP.md to reflect 0.9.x shipped features and 0.10.x forward plan

## [0.9.9] - 2026-02-16
- build(deps): bump fast-xml-parser from 5.3.5 to 5.3.6
- build(deps-dev): bump rimraf from 6.1.2 to 6.1.3

## [0.9.8] - 2026-02-13
- build(deps-dev): bump @types/node from 25.2.0 to 25.2.2

## [0.9.7] - 2026-02-03
- build(deps): bump soap from 1.6.3 to 1.6.4
- build(deps): bump fast-xml-parser from 5.3.3 to 5.3.4
- build(deps-dev): bump @types/node from 25.0.10 to 25.2.0

## [0.9.6] - 2026-01-27
- build(deps): update Fastify to 5.7.2 and @types/node to 25.0.10

## [0.9.5] - 2026-01-25
- build(deps): bump lodash from 4.17.21 to 4.17.23

## [0.9.4] - 2026-01-20

- build: update Fastify and @types/node dev dependencies
- build: update esbuild, fast-json-stringify, fastq, find-my-way, pino, sax, thread-stream and related packages
- chore(scripts): refactor npm scripts for smoke tests to use a reset step and improve consistency
- test: expand tsconfig.smoke.json includes for better test coverage
- docs: document changes in CHANGELOG.md

## [0.9.3] - 2026-01-13

- version: bump versions of node and soap in package.json and package-lock.json
- docs(readme): reorganize README with developer-focused structure - pipeline-first commands, 60-second quick start, decision matrix, and production concerns

## [0.9.2] - 2026-01-11

- feat(app): add runnable Fastify application generator with client and gateway integration
- fix(openapi): remove top-level `required` when using `allOf` for type inheritance
- fix(gateway): flatten `allOf` compositions in gateway schemas for Fastify serialization compatibility

## [0.9.1] - 2026-01-10

- docs(readme): update mission statement to reflect production-ready gateway instead of scaffolding
- docs(readme): update feature table - change "Fastify Gateway Scaffolding" to "Fastify Gateway Generation" with production-ready description
- docs(readme): update commands overview table - gateway command now shows "Production REST gateway with SOAP integration"
- docs(readme): remove outdated v0.8.0 status note from gateway command documentation
- docs(readme): update gateway command purpose to emphasize production-ready handlers with automatic SOAP integration
- docs(readme): clarify generated output structure shows route files with full handler implementations
- docs(readme): update stub handler mode section to clarify it's for backward compatibility or custom transformation logic

## [0.9.0] - 2026-01-10

- feat(gateway): generate fully functional route handlers that call SOAP client and return envelope responses
- feat(gateway): add `runtime.ts` module with envelope builders (`buildSuccessEnvelope`, `buildErrorEnvelope`) and centralized error handling
- feat(gateway): add `plugin.ts` as Fastify plugin wrapper for simplified integration with decorator support
- feat(gateway): route URLs derived from OpenAPI paths (respects `--openapi-base-path` from OpenAPI generation)
- feat(cli): add `--gateway-stub-handlers` flag for backward-compatible stub generation
- feat(cli): add `--gateway-client-class-name` and `--gateway-decorator-name` override flags
- feat(cli): add `--catalog-file` option for gateway command to load operation metadata
- feat(cli): add `--gateway-skip-plugin` and `--gateway-skip-runtime` flags
- feat(cli): pipeline command now supports all gateway flags for full control
- feat(compiler): add `inputTypeName` and `outputTypeName` fields to operation metadata in catalog

## [0.8.19] - 2026-01-09

- fix(openapi): handle inline string literal unions in schema generation - types with attributes like `"Create" | "Read" | "Update" | "Delete"` now correctly emit as `{ type: "string", enum: [...] }` instead of failing with unknown referenced type error

## [0.8.18] - 2026-01-09

- fix(compiler): prevent stack overflow on circular type references by moving cycle detection before pascal() call in getOrCompileComplex(), fixes #44

## [0.8.17] - 2026-01-07

- Build(deps): bump soap from 1.6.1 to 1.6.2

## [0.8.16] - 2025-12-29

- Build(deps-dev): bump @types/node from 25.0.2 to 25.0.3

## [0.8.15] - 2025-12-16

- build(deps-dev): bump @types/node to 25.0.2 and update version in package.json
- deployment(ci): update release workflow to remove unnecessary environment config

## [0.8.14] - 2025-12-15

- feat(release): update version and fix repository URLs

## [0.8.11] - 2025-12-14

- feat(release): enhance release workflow and update versioning.

## [0.8.1] - 2025-12-14

- feat(release): enhance release workflow and update versioning.

## [0.8.0] - 2025-12-13

- BREAKING refactor(gateway): change URN format to service-first structure - URN IDs now use
`urn:services:{service}:{version}:schemas:{models|operations}:{slug}` instead of
`urn:schema:{version}:services:{service}:{models|operations}:{slug}` for better namespace hierarchy and service-based filtering
- BREAKING refactor(gateway): remove automatic version/service detection -
`--gateway-version-prefix` and
`--gateway-service-name` are now always required for gateway and pipeline commands
- docs(readme): remove all emojis and icon characters from body text (keeping only badges at top and sponsor icons at bottom)
- docs(readme): replace arrow symbols with simple text (becomes, to) for better readability and accessibility
- docs(readme): fix typo in Handler Implementation heading
- docs(readme): remove em dashes and AI-style emphasis for more natural, human-readable text
- docs(readme): simplify language and remove unnecessary formal phrasing throughout documentation
- docs(readme): clarify runtime vs development dependencies in Installation section
- docs(readme): clarify gateway command generates scaffolding (routes + schemas) with handler stubs, not fully functional gateway yet
- docs(readme): add version 0.8.0 status indicator explaining basic scaffolding with full handler generation planned for future
- docs(readme): update mission statement and feature table to accurately reflect current gateway scaffolding capabilities
- docs(readme): add workflow steps showing manual handler implementation is currently required
- docs(readme): add catalog file organization section with co-location patterns by command
- docs(readme): add complete gateway command documentation with Fastify integration patterns
- docs(readme): add programmatic API documentation for all 4 exported functions
- docs(readme): comprehensive rewrite to document all 5 CLI commands (compile, client, openapi, gateway, pipeline)
- docs(readme): expand troubleshooting section with catalog location guidance
- docs(readme): remove inline catalog comments from code blocks for cleaner copy-paste experience
- docs(readme): standardize all CLI flag names to hyphenated format throughout documentation
- docs(readme): update all examples to reflect catalog co-location behavior
- feat(catalog): implement intelligent catalog co-location - defaults to output directory instead of hardcoded tmp/ path
- feat(cli): client command now defaults catalog to {client-dir}/catalog.json for better organization
- feat(cli): openapi command now defaults catalog to {openapi-file-dir}/catalog.json for consistency
- feat(cli): pipeline command uses intelligent cascade for catalog location (client-dir > openapi-dir > gateway-dir > tmp/)
- feat(gateway): add YAML OpenAPI file support alongside JSON based on file extension (.yaml/.yml)
- feat(gateway): ensure gateway success messages always show absolute paths for consistency with other commands
- feat(openapi): improve success message to show actual generated file path instead of base directory
- feat(output): add consistent console output for gateway generation in pipeline and standalone gateway command
- feat(output): improve pipeline completion message to show which operations were generated (client + OpenAPI + gateway)
- feat(pipeline): add discovery info messages (schemas, types, operations) matching client command output
- feat(pipeline): add success messages with output paths for each generation step (client, OpenAPI, gateway)
- fix(cli): correct catalog-file option descriptions to match actual default behavior in client and openapi commands
- fix(cli): remove unreachable else branch in client command catalog loading logic
- fix(scripts): update all package.json smoke scripts to use correct CLI flag names (--wsdl-source, --catalog-file, --client-dir, --openapi-file, --gateway-dir, --gateway-service-name, --gateway-version-prefix, --openapi-format, --openapi-servers)
- refactor(ci): optimize CI to run only smoke:pipeline (complete workflow test covering all three operations: client + openapi + gateway)
- refactor(cli)!: standardize all CLI options to lowercase hyphenated format (BREAKING:
  `--versionTag`→
  `--version-tag`,
  `--basePath`→
  `--base-path`,
  `--pathStyle`→
  `--path-style`,
  `--closedSchemas`→
  `--closed-schemas`,
  `--pruneUnusedSchemas`→
  `--prune-unused-schemas`)
- refactor(cli): consolidate deprecation warnings with warnDeprecated helper
- refactor(cli): deduplicate status code parsing logic across pipeline and gateway commands
- refactor(cli): extract shared utilities to src/util/cli.ts for better code reuse
- refactor(cli): rename hasStandardLayoutArgs to hasRequiredPathArgs for clarity (checks path construction args, not layout)
- refactor(cli): standardize error handling with handleCLIError utility
- refactor(cli): standardize format and validation option resolution
- refactor(config): add resolveCompilerOptions helper for consistent option merging across CLI, pipeline, and API
- refactor(logging): eliminate redundant schema count messages between loader and CLI
- refactor(logging): reduce verbosity by removing individual file write messages, keeping only high-level progress and success indicators
- refactor(logging): remove inconsistent [wsdl] prefix from loader messages for unified output format
- refactor(logging): remove redundant OpenAPI validation success message (only report validation failures)
- refactor(logging): standardize console output with [ERROR], [WARNING], [SUCCESS] prefixes and remove emojis for better terminal compatibility
- refactor(scripts): optimize ci script to run only smoke:pipeline (eliminates redundant smoke test runs)
- refactor(scripts): simplify npm scripts to smoke:client, smoke:openapi, smoke:pipeline (3 functional smoke tests)
- refactor(scripts): update smoke:gateway to use co-located catalog from client generation

## [0.7.15] - 2025-12-10

- chore(gitignore): add rule to ignore all temp files
- Build(deps-dev): bump rimraf from 6.0.1 to 6.1.2
- Build(deps): bump fast-xml-parser from 5.3.0 to 5.3.2
- Build(deps-dev): bump @types/yargs from 17.0.33 to 17.0.35
- Build(deps): bump types/node from 24.9.1 to 24.10.1
- Build(deps): bump typescript from 5.9.2 to 5.9.3
- Build(deps): bump actions/checkout from 5 to 6

## [0.7.14] - 2025-11-19

- feat(docs): enhance README with additional flags and defaults
- Build(deps-dev): bump glob from 11.0.3 to 11.1.0 by @dependabot[bot]
- Build(deps): bump js-yaml from 4.1.0 to 4.1.1 by @dependabot[bot]

## [0.7.13] - 2025-11-14

- fix(version): correct the version number in package.json to 0.7.13 to keep up with tagging

## [0.7.12] - 2025-10-10

- fix(docs): improve README formatting and clarity (broken tables)

## [0.7.11] - 2025-10-01

- Build(deps-dev): bump tsx from 4.20.5 to 4.20.6 by @dependabot[bot] in #19
- Build(deps): bump fast-xml-parser from 5.2.5 to 5.3.0 by @dependabot[bot] in #21
- Build(deps): bump actions/setup-node from 5 to 6 by @dependabot[bot] in #25
- Build(deps): bump @apidevtools/swagger-parser from 10.1.1 to 12.1.0 by @dependabot[bot] in #26
- Build(deps-dev): bump @types/node from 24.5.2 to 24.9.1 by @dependabot[bot] in #27
- Build(deps): bump soap from 1.4.1 to 1.6.0 by @dependabot[bot] in #28

## [0.7.1] - 2025-09-23

- feat(openapi): introduce always-on standard response envelope (base + alphabetized extensions + error object) with customizable --envelope-namespace / --error-namespace and global alphabetical sorting of paths, methods, schemas, securitySchemes, and parameters
- fix(openapi): omit non-default jsonSchemaDialect to prevent IDE warnings; add deterministic default server '/' when none supplied via --servers; alphabetically sort component section keys & operation tag arrays; introduce underscore collision avoidance for envelope/error namespace concatenation (e.g. FooResponse_ResponseEnvelope)

## [0.7.0] - 2025-09-23

- feat(openapi): add fail-fast validation of unknown schema refs/base types in buildComplexSchema to prevent dangling $ref emissions
- feat(openapi): add OpenAPI 3.1 generation subcommand and programmatic API (generateOpenAPI) with schema/path/security support
- feat(openapi): support YAML output via --yaml flag or .yaml/.yml extension
- feat(openapi): add tag inference heuristics (--tag-style default|first|service)
- feat(openapi): add optional spec validation using swagger-parser (--validate)
- feat(pipeline): add one-shot generation subcommand (pipeline) and programmatic API runGenerationPipeline
- docs(readme): improve examples clarity with explicit references to examples/minimal/weather.wsdl
- feat(npm): add clean:tmp script for comprehensive temporary directory cleanup
- fix(openapi): replace flawed custom YAML serializer with js-yaml library for proper YAML formatting and IDE compatibility
- feat(ci): auto-cleanup validation test artifacts after successful CI completion for cleaner workspace
- chore(ci): consolidate pipeline artifacts (client, types, utils, catalog, openapi.{json,yaml}) into single output directory (no nested pipeline folder)

## [0.6.3] - 2025-09-22

- build(deps): update dependencies to version 0.25.10

## [0.6.2] - 2025-09-16

- chore(ci): update permissions for CI jobs

## [0.6.1] - 2025-09-16

- build(deps): bump soap from 1.3.0 to 1.4.1
- build(deps-dev): bump @types/node from 24.3.0 to 24.3.1 and 24.3.1 to 24.4.0
- build(deps): bump actions/setup-node from 4 to 5

## [0.6.0] - 2025-09-06

- docs: comprehensive documentation improvements with enhanced usage examples and API reference
- feat: enable GitHub Discussions for community feedback and feature requests
- docs: simplify ROADMAP.md to reflect realistic scope for small project with 2 contributors
- docs: clarify OpenAPI 3.1 generation goals for 0.7.x series to enable REST API gateways
- feat: add --nillable-as-optional CLI flag to treat nillable elements as optional properties (thanks @GerryWilko)
- fix: correct utils file generation in programmatic API - was generating as meta.ts instead of utils.ts (thanks @GerryWilko)

## [0.5.0] - 2025-08-21

- refactor(clientEmitter): properly pass operation input and output types to call() method

## [0.4.2] - 2025-08-21

- refactor(clientEmitter): update constructor logic and remove redundant source type check, fix semicolon usage

## [0.4.1] - 2025-08-21

- fix(docs): update README with correct package name and installation instructions
- docs(readme): elaborate Features section with detailed advanced feature list for SOAP pain points
- docs(readme): improve Introduction section with concise overview and key benefits
- docs(readme): enhance Troubleshooting section with clearer, example-driven guidance ith correct package name and installation instructions

## [0.4.0] - 2025-08-21

- Added
  `compileWsdlToProject` function for programmatic API usage
- Added
  `--catalog` flag and
  `catalogEmitter` for WSDL compilation introspection
- Refactored emitters: consolidated meta, ops, and runtime; introduced
  `utilsEmitter` for runtime metadata
- Updated
  `clientEmitter` to embed marshaling/unmarshalling logic and include
  `requestRaw` in response types
- Centralized utilities in
  `util/tools` (string, XML, and name‑derivation helpers)
- Enhanced
  `schemaCompiler` to handle complex/simpleContent inheritance and WS-Policy scanning
- Improved
  `typesEmitter` to support simpleContent extensions and consistent property ordering

## [0.3.0] - 2025-08-19

- fix(runtime): serialize XML attributes via attributes for node-soap; accept both $attributes/attributes on input; hoist attributes from responses; normalize boolean/number attribute values to strings (src/emit/runtimeEmitter.ts, generated runtime.ts).
- fix(runtime): remove import.meta/createRequire; add universal CJS/ESM loader for soap; resolve IDE “possibly uninitialized” warning by avoiding optional chaining on default export (src/emit/runtimeEmitter.ts).

## [0.2.72] - 2025-08-19

- fix(runtime): emit XML attributes via 'attributes' (node-soap) instead of '$attributes' elements; accept both '$attributes'/'attributes' on input; hoist attrs from 'attributes'/'$' on parse.
- refactor(runtime): load 'soap' dynamically for ESM/CJS interop (prefer import(), fallback to require()).

## [0.2.71] - 2025-08-18

- refactor(schemaCompiler): inclined redundant variable

## [0.2.7] - 2025-08-18

- refactor(schemaCompiler): stop inlining element @type complex types; emit TS type aliases and add meta synonyms to avoid duplication and preserve element↔type mapping

## [0.2.6] - 2025-08-18

- fix(schemaCompiler): merge duplicate complexType definitions by consolidating attributes and elements

## [0.2.5] - 2025-08-18

- fix(schemaCompiler): recursively traverse nested
  `<sequence>`,
  `<choice>`, and
  `<all>` groups so inner
  `<element>` declarations (e.g., BookingChannels, Errors, Success, TPA_Extensions, Warnings) are correctly emitted in generated interfaces

## [0.2.4] - 2025-08-18

- fix(util/pascal): only prefix '_' when the whole identifier equals a reserved word; stop over-prefixing names that merely start with one (e.g., Aspect, AsyncJob).
- feat(emitter/types): add explanatory comments for attributes/elements and sort them for clarity in generated interfaces.

## [0.2.3] - 2025-08-18

- Preserve underscores and $ in generated TypeScript identifiers; sanitize others and ensure valid identifier start.
- Quote generated property names that are not valid TypeScript identifiers (e.g., containing hyphens).
- Emit client methods using computed property names to support operations with non-identifier names.
- Guard against reserved TypeScript keywords by prefixing an underscore when necessary.
- docs(README): fix malformed code fences and overlapping blocks; clarify XML mapping with $value/attributes and identifier tip examples.

## [0.2.2] - 2025-08-18

- Name generated client class after WSDL service (e.g., Weather → WeatherSoapClient); fallback to WSDL filename or GeneratedSoapClient.
- Add CLI flag --client-name to override the exported client class name.
- Document client naming behavior and --client-name in README (generation section).
- Update copilot-instructions to enforce capturing session edits under Unreleased and add release-prep workflow steps.
- Clarify and demonstrate the reserved
  `$value` key for literal XML content in README usage example.

## [0.2.1] - 2025-08-18

- Add WS-Policy parsing to detect security requirements (e.g., usernameToken, https) from WSDL bindings and operations.
- Include security hints in generated client JSDoc and runtime warnings if security is missing.
- Extend runtime factory to accept and apply a
  `security` option for node-soap clients.
- Update README with examples and documentation for security configuration and WS-Policy hints.
- Fix README install instructions to use correct package name (@techspokes/typescript-wsdl-client) to prevent 404 errors.

## [0.2.0] - 2025-08-18

- Enrich schemaCompiler operations by extracting SOAP action URIs from WSDL
  `<soap:operation>` bindings.

## [0.1.91] - 2025-08-17

- Update copilot-instructions to include best practices for naming and commenting.
- Improve variable naming and comments in index.ts and config.ts for clarity and maintainability.
- Add console logs for schema, type, and operation counts in CLI output.
- Document local CLI invocation methods in README (tsx, npm run dev, npm link).
- Enhance schemaCompiler.ts with detailed comments explaining the type compilation flow and SOAP binding operations extraction improvements.
- Enforce braces on all conditional statements in schemaCompiler.ts for consistent code style.

## [0.1.9] - 2025-08-17

- Replace email links in public Markdown files with link to contact page.
- Initial community scaffolding: CI, issue/PR templates, docs.
