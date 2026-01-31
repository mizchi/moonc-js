// MoonBit Language Service
// Provides IDE-like functionality

import type {
  Position,
  Range,
  CompletionItem,
  SymbolInfo,
  HoverInfo,
  Diagnostic,
  TextDocument,
  ASTNode,
  TopFuncDef,
  TopTypeDef,
  TopTest,
  ParseError,
} from "./types.ts";

import {
  parse,
  extractFunctions,
  extractTypes,
  findNodeAtPosition,
  isParserInitialized,
} from "./parser.ts";

// Compiler diagnostics from moonc
export interface CompilerDiagnostic {
  level: "error" | "warning" | "info";
  message: string;
  error_code?: number;
  loc?: {
    path: string;
    start: { line: number; col: number };
    end: { line: number; col: number };
  };
}

// Compiler interface for getting diagnostics
export interface Compiler {
  compile(source: string): Promise<{
    success: boolean;
    diagnostics?: CompilerDiagnostic[];
    stderr?: string;
  }>;
}

// Document manager
export class DocumentManager {
  private documents: Map<string, TextDocument> = new Map();
  private compiler: Compiler | null = null;

  setCompiler(compiler: Compiler): void {
    this.compiler = compiler;
  }

  async open(uri: string, content: string): Promise<TextDocument> {
    const doc: TextDocument = {
      uri,
      version: 1,
      content,
    };
    await this.updateDocument(doc);
    this.documents.set(uri, doc);
    return doc;
  }

  async update(uri: string, content: string): Promise<TextDocument | undefined> {
    const existing = this.documents.get(uri);
    if (!existing) return undefined;

    const doc: TextDocument = {
      ...existing,
      version: existing.version + 1,
      content,
    };
    await this.updateDocument(doc);
    this.documents.set(uri, doc);
    return doc;
  }

  close(uri: string): void {
    this.documents.delete(uri);
  }

  get(uri: string): TextDocument | undefined {
    return this.documents.get(uri);
  }

  getAll(): TextDocument[] {
    return Array.from(this.documents.values());
  }

  private async updateDocument(doc: TextDocument): Promise<void> {
    // Parse if parser is available
    if (isParserInitialized()) {
      const parseResult = parse(doc.content);
      doc.ast = parseResult.ast;
      doc.parseErrors = parseResult.errors;
      doc.diagnostics = this.convertParseErrors(parseResult.errors);
    } else {
      doc.diagnostics = [];
    }

    // Get compiler diagnostics if compiler is available
    if (this.compiler) {
      try {
        const compileResult = await this.compiler.compile(doc.content);
        if (!compileResult.success && compileResult.diagnostics) {
          const compileDiags = compileResult.diagnostics.map((d) =>
            this.convertCompilerDiagnostic(d)
          );
          doc.diagnostics = [...(doc.diagnostics || []), ...compileDiags];
        } else if (!compileResult.success && compileResult.stderr) {
          // Parse stderr for diagnostics
          const stderrDiags = this.parseStderrDiagnostics(compileResult.stderr);
          doc.diagnostics = [...(doc.diagnostics || []), ...stderrDiags];
        }
      } catch {
        // Compiler not available, skip
      }
    }
  }

  private convertParseErrors(errors: ParseError[]): Diagnostic[] {
    return errors.map((e) => ({
      range: {
        start: { line: e.start_line - 1, character: e.start_col - 1 },
        end: { line: e.end_line - 1, character: e.end_col - 1 },
      },
      severity: "Error" as const,
      message: e.message,
      source: "moonbit-parser",
    }));
  }

  private convertCompilerDiagnostic(d: CompilerDiagnostic): Diagnostic {
    const loc = d.loc;
    return {
      range: {
        start: { line: (loc?.start.line ?? 1) - 1, character: (loc?.start.col ?? 1) - 1 },
        end: { line: (loc?.end.line ?? 1) - 1, character: (loc?.end.col ?? 1) - 1 },
      },
      severity: d.level === "error" ? "Error" : d.level === "warning" ? "Warning" : "Information",
      message: d.message,
      source: "moonc",
      code: d.error_code?.toString(),
    };
  }

  private parseStderrDiagnostics(stderr: string): Diagnostic[] {
    const diagnostics: Diagnostic[] = [];
    const lines = stderr.split("\n");

    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        if (parsed.$message_type === "diagnostic") {
          diagnostics.push(this.convertCompilerDiagnostic({
            level: parsed.level,
            message: parsed.message,
            error_code: parsed.error_code,
            loc: parsed.loc,
          }));
        }
      } catch {
        // Not JSON, skip
      }
    }

    return diagnostics;
  }
}

// Helper to extract name from various AST node formats
function extractName(node: ASTNode): string {
  const raw = node as unknown as {
    name?: string | { v?: string; name?: string };
    fun_decl?: { name?: { name?: string } };
    0?: { tycon?: string };  // TypeDecl structure
    type_decl?: { binder?: { name?: string } };
    binder?: { name?: string };
  };

  // Try fun_decl.name.name (function)
  if (raw.fun_decl?.name?.name) return raw.fun_decl.name.name;

  // Try [0].tycon (TypeDecl structure)
  if (raw[0]?.tycon) return raw[0].tycon;

  // Try type_decl.binder.name or binder.name (type)
  if (raw.type_decl?.binder?.name) return raw.type_decl.binder.name;
  if (raw.binder?.name) return raw.binder.name;

  // Try name.v (test) or name (string)
  if (typeof raw.name === "object" && raw.name !== null) {
    if ("v" in raw.name) return raw.name.v ?? "?";
    if ("name" in raw.name) return raw.name.name ?? "?";
  }
  if (typeof raw.name === "string") return raw.name;

  return "?";
}

// Get symbols from document
export function getDocumentSymbols(doc: TextDocument): SymbolInfo[] {
  if (!doc.ast) return [];

  const symbols: SymbolInfo[] = [];

  for (const node of doc.ast) {
    const loc = node.loc;
    const range: Range = {
      start: { line: loc.start_line - 1, character: loc.start_col - 1 },
      end: { line: loc.end_line - 1, character: loc.end_col - 1 },
    };

    const name = extractName(node);

    switch (node.type) {
      case "TopFuncDef":
        symbols.push({
          name,
          kind: "Function",
          range,
          detail: formatFunctionSignature({ ...node as TopFuncDef, name }),
        });
        break;
      case "TopTypeDef": {
        const raw = node as unknown as { type_decl?: { components?: { type?: string } } };
        symbols.push({
          name,
          kind: "Type",
          range,
          detail: raw.type_decl?.components?.type,
        });
        break;
      }
      case "TopTest":
        symbols.push({
          name: name || "anonymous test",
          kind: "Test",
          range,
        });
        break;
      case "TopTrait":
        symbols.push({
          name,
          kind: "Trait",
          range,
        });
        break;
      case "TopImpl": {
        const raw = node as unknown as { method_name?: string; self_ty?: { type?: string } };
        symbols.push({
          name: raw.method_name || name,
          kind: "Method",
          range,
          detail: `impl for ${raw.self_ty?.type || "?"}`,
        });
        break;
      }
    }
  }

  return symbols;
}

// Get hover info at position
export function getHoverInfo(doc: TextDocument, position: Position): HoverInfo | undefined {
  if (!doc.ast) return undefined;

  const node = findNodeAtPosition(doc.ast, position.line + 1, position.character + 1);
  if (!node) return undefined;

  const contents = formatNodeInfo(node);
  const loc = node.loc;

  return {
    contents,
    range: {
      start: { line: loc.start_line - 1, character: loc.start_col - 1 },
      end: { line: loc.end_line - 1, character: loc.end_col - 1 },
    },
  };
}

// Get completions at position
export function getCompletions(
  doc: TextDocument,
  _position: Position
): CompletionItem[] {
  const items: CompletionItem[] = [];

  // Keywords
  const keywords = [
    "fn", "pub", "priv", "let", "mut", "const", "type", "struct", "enum",
    "trait", "impl", "test", "if", "else", "match", "for", "while", "loop",
    "break", "continue", "return", "try", "catch", "raise", "async", "await",
    "true", "false", "Self", "derive",
  ];

  for (const kw of keywords) {
    items.push({
      label: kw,
      kind: "Keyword",
      detail: "keyword",
    });
  }

  // Symbols from current document
  if (doc.ast) {
    for (const func of extractFunctions(doc.ast)) {
      if (func.name && func.name !== "?") {
        items.push({
          label: func.name,
          kind: "Function",
          detail: formatFunctionSignature(func),
        });
      }
    }

    for (const ty of extractTypes(doc.ast)) {
      if (ty.name && ty.name !== "?") {
        items.push({
          label: ty.name,
          kind: "Type",
          detail: ty.components?.type,
        });
      }
    }
  }

  // Snippets
  items.push({
    label: "fn",
    kind: "Snippet",
    detail: "function definition",
    insertText: "fn ${1:name}(${2:params}) -> ${3:ReturnType} {\n  ${0}\n}",
  });

  items.push({
    label: "test",
    kind: "Snippet",
    detail: "test definition",
    insertText: 'test "${1:test name}" {\n  ${0}\n}',
  });

  items.push({
    label: "struct",
    kind: "Snippet",
    detail: "struct definition",
    insertText: "struct ${1:Name} {\n  ${0}\n}",
  });

  items.push({
    label: "enum",
    kind: "Snippet",
    detail: "enum definition",
    insertText: "enum ${1:Name} {\n  ${0}\n}",
  });

  return items;
}

// Format function signature for display
function formatFunctionSignature(func: TopFuncDef): string {
  const params = (func.params || [])
    .map((p) => `${p.label ? p.label + "~ " : ""}${p.name}${p.ty ? ": " + formatType(p.ty) : ""}`)
    .join(", ");
  const ret = func.return_type ? ` -> ${formatType(func.return_type)}` : "";
  const name = func.name || "?";
  return `fn ${name}(${params})${ret}`;
}

// Format type for display
function formatType(ty: { type: string; [key: string]: unknown }): string {
  if (!ty) return "?";
  switch (ty.type) {
    case "Name":
      return (ty.name as string) || "?";
    case "Arrow":
      return `(${(ty.args as { type: string }[])?.map(formatType).join(", ") || ""}) -> ${formatType(ty.res as { type: string })}`;
    case "Tuple":
      return `(${(ty.tys as { type: string }[])?.map(formatType).join(", ") || ""})`;
    case "Option":
      return `${formatType(ty.ty as { type: string })}?`;
    default:
      return ty.type || "?";
  }
}

// Format node info for hover
function formatNodeInfo(node: ASTNode): string {
  switch (node.type) {
    case "TopFuncDef":
      return `**Function**\n\`\`\`moonbit\n${formatFunctionSignature(node as TopFuncDef)}\n\`\`\``;
    case "TopTypeDef": {
      const ty = node as TopTypeDef;
      return `**Type**\n\`\`\`moonbit\ntype ${ty.name} // ${ty.components.type}\n\`\`\``;
    }
    case "TopTest":
      return `**Test**\n${(node as TopTest).name || "anonymous"}`;
    case "TopTrait":
      return `**Trait**\n${(node as { name: string }).name}`;
    case "TopImpl":
      return `**Implementation**\n${(node as { method_name: string }).method_name}`;
    default:
      return node.type;
  }
}

// Main language service class
export class MoonBitLanguageService {
  private docManager = new DocumentManager();

  setCompiler(compiler: Compiler): void {
    this.docManager.setCompiler(compiler);
  }

  async openDocument(uri: string, content: string): Promise<Diagnostic[]> {
    const doc = await this.docManager.open(uri, content);
    return doc.diagnostics || [];
  }

  async updateDocument(uri: string, content: string): Promise<Diagnostic[]> {
    const doc = await this.docManager.update(uri, content);
    return doc?.diagnostics || [];
  }

  closeDocument(uri: string): void {
    this.docManager.close(uri);
  }

  getSymbols(uri: string): SymbolInfo[] {
    const doc = this.docManager.get(uri);
    return doc ? getDocumentSymbols(doc) : [];
  }

  getHover(uri: string, position: Position): HoverInfo | undefined {
    const doc = this.docManager.get(uri);
    return doc ? getHoverInfo(doc, position) : undefined;
  }

  getCompletions(uri: string, position: Position): CompletionItem[] {
    const doc = this.docManager.get(uri);
    return doc ? getCompletions(doc, position) : [];
  }

  getDiagnostics(uri: string): Diagnostic[] {
    const doc = this.docManager.get(uri);
    return doc?.diagnostics || [];
  }
}
