// MoonBit Parser wrapper
// Uses moonbitlang/parser compiled to JS

import type {
  ASTNode,
  ParseError,
  Location,
  TopFuncDef,
  TopTypeDef,
  TopTest,
} from "./types.ts";

export interface ParseResult {
  ast: ASTNode[];
  errors: ParseError[];
}

// Parser module interface
export interface ParserModule {
  parse_to_json: (source: string) => string;
  parse_to_json_with_errors: (source: string) => string;
}

// Raw parse result from moonbitlang/parser
interface RawParseResult {
  ast: { type: "Program"; body: RawASTNode[] };
  errors: ParseError[];
}

interface RawASTNode {
  type: string;
  [key: string]: unknown;
}

let parserModule: ParserModule | null = null;

// Initialize parser with module
export function initParser(module: ParserModule): void {
  parserModule = module;
}

// Check if parser is initialized
export function isParserInitialized(): boolean {
  return parserModule !== null;
}

// Parse MoonBit source code to AST
export function parse(source: string): ParseResult {
  if (!parserModule) {
    throw new Error("Parser not initialized. Call initParser() first.");
  }

  const resultJson = parserModule.parse_to_json_with_errors(source);
  const raw = JSON.parse(resultJson) as RawParseResult;
  const ast = raw.ast.body.map(transformNode);
  return { ast, errors: raw.errors };
}

// Parse and return only AST (ignore errors)
export function parseAST(source: string): ASTNode[] {
  if (!parserModule) {
    throw new Error("Parser not initialized. Call initParser() first.");
  }

  const resultJson = parserModule.parse_to_json(source);
  const raw = JSON.parse(resultJson) as { type: "Program"; body: RawASTNode[] };
  return raw.body.map(transformNode);
}

// Transform raw AST node to our typed format
function transformNode(node: RawASTNode): ASTNode {
  const type = node.type.replace("Impl::", "");
  return {
    ...node,
    type,
    loc: extractLocation(node),
  } as ASTNode;
}

function extractLocation(node: RawASTNode): Location {
  const loc = node.loc as { start?: { lnum?: number; cnum?: number }; end?: { lnum?: number; cnum?: number } } | null;
  return {
    start_line: loc?.start?.lnum ?? 1,
    start_col: loc?.start?.cnum ?? 1,
    end_line: loc?.end?.lnum ?? 1,
    end_col: loc?.end?.cnum ?? 1,
  };
}

// Check if source has parse errors
export function hasParseErrors(source: string): boolean {
  const result = parse(source);
  return result.errors.length > 0;
}

// Get parse errors only
export function getParseErrors(source: string): ParseError[] {
  const result = parse(source);
  return result.errors;
}

// Extract function definitions
export function extractFunctions(ast: ASTNode[]): TopFuncDef[] {
  return ast
    .filter((node): node is TopFuncDef => node.type === "TopFuncDef")
    .map(node => {
      // Extract name from fun_decl.name.name
      const rawNode = node as unknown as { fun_decl?: { name?: { name?: string } } };
      return {
        ...node,
        name: rawNode.fun_decl?.name?.name ?? node.name ?? "?",
      };
    });
}

// Extract type definitions
export function extractTypes(ast: ASTNode[]): TopTypeDef[] {
  return ast
    .filter((node): node is TopTypeDef => node.type === "TopTypeDef")
    .map(node => {
      // Extract name from [0].tycon (TypeDecl structure)
      const rawNode = node as unknown as {
        0?: { tycon?: string };
        type_decl?: { binder?: { name?: string } };
        binder?: { name?: string };
      };
      return {
        ...node,
        name: rawNode[0]?.tycon ?? rawNode.type_decl?.binder?.name ?? rawNode.binder?.name ?? node.name ?? "?",
      };
    });
}

// Extract test definitions
export function extractTests(ast: ASTNode[]): TopTest[] {
  return ast
    .filter((node): node is TopTest => node.type === "TopTest")
    .map(node => {
      // Extract name - could be { v: string, loc: ... } or string
      const rawName = node.name as unknown;
      const name = typeof rawName === "object" && rawName !== null && "v" in rawName
        ? (rawName as { v: string }).v
        : typeof rawName === "string"
          ? rawName
          : undefined;
      return {
        ...node,
        name,
      };
    });
}

// Find node at position
export function findNodeAtPosition(
  ast: ASTNode[],
  line: number,
  col: number
): ASTNode | undefined {
  return ast.find((node) => {
    const loc = node.loc;
    if (!loc) return false;
    if (line < loc.start_line || line > loc.end_line) return false;
    if (line === loc.start_line && col < loc.start_col) return false;
    if (line === loc.end_line && col > loc.end_col) return false;
    return true;
  });
}
