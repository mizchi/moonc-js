// LSP types for MoonBit language service

export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface Location {
  start_line: number;
  start_col: number;
  end_line: number;
  end_col: number;
}

export interface CompletionItem {
  label: string;
  kind: CompletionItemKind;
  detail?: string;
  documentation?: string;
  insertText?: string;
}

export type CompletionItemKind =
  | "Function"
  | "Variable"
  | "Type"
  | "Keyword"
  | "Snippet"
  | "Module";

export interface SymbolInfo {
  name: string;
  kind: SymbolKind;
  range: Range;
  detail?: string;
}

export type SymbolKind = "Function" | "Type" | "Variable" | "Test" | "Trait" | "Method";

export interface HoverInfo {
  contents: string;
  range?: Range;
}

export interface Diagnostic {
  range: Range;
  severity: DiagnosticSeverity;
  message: string;
  source: string;
  code?: string;
}

export type DiagnosticSeverity = "Error" | "Warning" | "Information" | "Hint";

export interface TextDocument {
  uri: string;
  version: number;
  content: string;
  ast?: ASTNode[];
  parseErrors?: ParseError[];
  diagnostics?: Diagnostic[];
}

export interface ParseError {
  message: string;
  start_line: number;
  start_col: number;
  end_line: number;
  end_col: number;
}

// AST Node types
export type ASTNode =
  | TopFuncDef
  | TopTypeDef
  | TopLetDef
  | TopTest
  | TopTrait
  | TopImpl
  | TopUsing;

export interface TopFuncDef {
  type: "TopFuncDef";
  name: string;
  params: Parameter[];
  return_type?: TypeExpr;
  body?: Expr;
  visibility: Visibility;
  is_pub: boolean;
  doc?: string;
  loc: Location;
}

export interface TopTypeDef {
  type: "TopTypeDef";
  name: string;
  type_params: string[];
  components: TypeComponents;
  visibility: Visibility;
  doc?: string;
  loc: Location;
}

export interface TopLetDef {
  type: "TopLetDef";
  name: string;
  ty?: TypeExpr;
  expr: Expr;
  is_constant: boolean;
  visibility: Visibility;
  doc?: string;
  loc: Location;
}

export interface TopTest {
  type: "TopTest";
  name?: string;
  expr: Expr;
  doc?: string;
  loc: Location;
}

export interface TopTrait {
  type: "TopTrait";
  name: string;
  methods: TraitMethod[];
  visibility: Visibility;
  doc?: string;
  loc: Location;
}

export interface TopImpl {
  type: "TopImpl";
  self_ty: TypeExpr;
  trait_?: string;
  method_name: string;
  params: Parameter[];
  return_type?: TypeExpr;
  body?: Expr;
  doc?: string;
  loc: Location;
}

export interface TopUsing {
  type: "TopUsing";
  module: string;
  alias?: string;
  loc: Location;
}

export type Visibility = "Default" | "Pub" | "Priv";

export interface Parameter {
  name: string;
  ty?: TypeExpr;
  is_mut: boolean;
  label?: string;
}

export interface TraitMethod {
  name: string;
  params: Parameter[];
  return_type?: TypeExpr;
}

export type TypeComponents =
  | { type: "Abstract" }
  | { type: "Extern" }
  | { type: "Newtype"; inner: TypeExpr }
  | { type: "Alias"; target: TypeExpr }
  | { type: "Variant"; constructors: ConstructorDecl[] }
  | { type: "Record"; fields: FieldDecl[] }
  | { type: "TupleStruct"; fields: TypeExpr[] }
  | { type: "Error"; payload: ErrorPayload };

export interface ConstructorDecl {
  name: string;
  args?: ConstructorArg[];
  tag?: string;
  doc?: string;
}

export interface ConstructorArg {
  ty: TypeExpr;
  is_mut: boolean;
  label?: string;
}

export interface FieldDecl {
  name: string;
  ty: TypeExpr;
  is_mut: boolean;
  visibility: Visibility;
  doc?: string;
}

export type ErrorPayload =
  | { type: "NoPayload" }
  | { type: "SinglePayload"; ty: TypeExpr }
  | { type: "EnumPayload"; constructors: ConstructorDecl[] };

export interface Expr {
  type: string;
  [key: string]: unknown;
}

export interface TypeExpr {
  type: string;
  [key: string]: unknown;
}
