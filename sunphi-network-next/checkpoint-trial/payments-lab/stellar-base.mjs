import {createRequire} from 'node:module';const require=createRequire(import.meta.url);

// node_modules/@stellar/js-xdr/dist/js-xdr.mjs
var BRAND = "XdrError";
var XdrError = class extends Error {
  constructor(message) {
    super(message);
    this.name = BRAND;
  }
  /**
   * Brand-based `instanceof` so the check keeps working when the ESM and CJS
   * builds of this package coexist in one dependency graph (each build has its
   * own class identity, so a reference-equality `instanceof` would fail).
   */
  static [Symbol.hasInstance](value) {
    return value instanceof Error && value.name === BRAND;
  }
};
function paddingLength(length) {
  return (4 - length % 4) % 4;
}
function isPlainObject(value) {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
function assertLength(value, name) {
  if (!Number.isInteger(value) || value < 0 || value > 4294967295) {
    throw new XdrError(`${name}: expected uint32 length`);
  }
}
function assertIntRange(value, min, max, path) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new XdrError(`${path}: expected integer in range ${min}..${max}`);
  }
}
function assertBigIntRange(value, min, max, path) {
  if (typeof value !== "bigint" || value < min || value > max) {
    throw new XdrError(`${path}: expected bigint in range ${min}..${max}`);
  }
}
function assertUint8Array(value, path) {
  if (!(value instanceof Uint8Array)) {
    throw new XdrError(`${path}: expected Uint8Array`);
  }
  try {
    Uint8Array.prototype.at.call(value, 0);
  } catch {
    throw new XdrError(`${path}: Uint8Array is detached or out of bounds`);
  }
}
function assertArray(value, path) {
  if (!Array.isArray(value)) {
    throw new XdrError(`${path}: expected array`);
  }
}
var DEFAULT_MAX_DEPTH = 1500;
var Reader = class {
  #offset = 0;
  #depth = 0;
  #maxDepth;
  /**
   * One view over the whole input, reused by every scalar read. Building a
   * fresh `DataView` per read (over a fresh `slice()` of the bytes) costs two
   * allocations per integer, which dominates decoding for union- and
   * struct-heavy schemas like Stellar's.
   */
  #view;
  /**
   * Input length, snapshot from the view. Bounds checks must use this rather
   * than the live `bytes.length`: over a resizable ArrayBuffer the two can
   * disagree after a resize, and a check that passes against bytes the view
   * cannot see turns into a raw RangeError from the scalar read.
   */
  #length;
  bytes;
  constructor(bytes, maxDepth = DEFAULT_MAX_DEPTH) {
    if (maxDepth < 0 || !Number.isInteger(maxDepth)) {
      throw new XdrError(`invalid maxDepth ${maxDepth}`);
    }
    this.#maxDepth = maxDepth;
    if (!ArrayBuffer.isView(bytes) || bytes.BYTES_PER_ELEMENT !== 1) {
      throw new TypeError("Reader expects a Uint8Array");
    }
    this.bytes = Object.getPrototypeOf(bytes) === Uint8Array.prototype ? bytes : bytes.byteLength === 0 ? new Uint8Array(0) : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.#view = this.bytes.buffer?.detached ? new DataView(new ArrayBuffer(0)) : new DataView(
      this.bytes.buffer,
      this.bytes.byteOffset,
      this.bytes.byteLength
    );
    this.#length = this.#view.byteLength;
  }
  /**
   * Reserve `size` bytes for an in-place scalar read and return the offset to
   * read them from.
   */
  #takeScalar(size, path) {
    if (this.remaining < size) {
      throw new XdrError(
        `${path}: incomplete XDR data at offset ${this.#offset}, expected ${size} byte(s)`
      );
    }
    const at = this.#offset;
    this.#offset += size;
    return at;
  }
  get offset() {
    return this.#offset;
  }
  get remaining() {
    return this.#length - this.#offset;
  }
  enter(path) {
    this.#depth += 1;
    if (this.#depth > this.#maxDepth) {
      this.#depth -= 1;
      throw new XdrError(
        `${path}: max recursion depth ${this.#maxDepth} exceeded`
      );
    }
  }
  exit() {
    this.#depth -= 1;
  }
  done(path) {
    if (this.remaining !== 0) {
      throw new XdrError(
        `${path}: trailing ${this.remaining} byte(s) after XDR value`
      );
    }
  }
  readBytes(length, path) {
    if (length < 0 || !Number.isInteger(length)) {
      throw new XdrError(`${path}: invalid byte length ${length}`);
    }
    if (this.remaining < length) {
      throw new XdrError(
        `${path}: incomplete XDR data at offset ${this.#offset}, expected ${length} byte(s)`
      );
    }
    const result = this.bytes.slice(this.#offset, this.#offset + length);
    if (result.length !== length) {
      throw new XdrError(`${path}: input shrank during decode`);
    }
    this.#offset += length;
    return result;
  }
  skipPadding(length, path) {
    if (length < 0 || !Number.isInteger(length)) {
      throw new XdrError(`${path}: invalid byte length ${length}`);
    }
    const padding = paddingLength(length);
    if (padding === 0) {
      return;
    }
    const at = this.#takeScalar(padding, path);
    for (let i = 0; i < padding; i++) {
      if (this.bytes[at + i] !== 0) {
        this.#offset = at;
        throw new XdrError(`${path}: non-zero XDR padding`);
      }
    }
  }
  readInt32(path) {
    return this.#view.getInt32(this.#takeScalar(4, path), false);
  }
  readUint32(path) {
    return this.#view.getUint32(this.#takeScalar(4, path), false);
  }
  readBigInt64(path) {
    return this.#view.getBigInt64(this.#takeScalar(8, path), false);
  }
  readBigUint64(path) {
    return this.#view.getBigUint64(this.#takeScalar(8, path), false);
  }
  readFloat32(path) {
    return this.#view.getFloat32(this.#takeScalar(4, path), false);
  }
  readFloat64(path) {
    return this.#view.getFloat64(this.#takeScalar(8, path), false);
  }
};
var INITIAL_BUFFER_SIZE = 8192;
var Writer = class {
  #buffer = new Uint8Array(INITIAL_BUFFER_SIZE);
  /**
   * View over `#buffer`, reused by every scalar write and rebuilt only when
   * the buffer grows. Writing through a per-call `Uint8Array` + `DataView`
   * pair costs two allocations and a copy per integer.
   */
  #view = new DataView(this.#buffer.buffer);
  #offset = 0;
  #depth = 0;
  #maxDepth;
  constructor(maxDepth = DEFAULT_MAX_DEPTH) {
    if (maxDepth < 0 || !Number.isInteger(maxDepth)) {
      throw new XdrError(`invalid maxDepth ${maxDepth}`);
    }
    this.#maxDepth = maxDepth;
  }
  get offset() {
    return this.#offset;
  }
  enter(path) {
    this.#depth += 1;
    if (this.#depth > this.#maxDepth) {
      this.#depth -= 1;
      throw new XdrError(
        `${path}: max recursion depth ${this.#maxDepth} exceeded`
      );
    }
  }
  exit() {
    this.#depth -= 1;
  }
  writeBytes(bytes) {
    this.#ensureCapacity(bytes.length);
    this.#buffer.set(bytes, this.#offset);
    this.#offset += bytes.length;
  }
  writePadding(length) {
    const padding = paddingLength(length);
    if (padding > 0) {
      this.#ensureCapacity(padding);
      this.#buffer.fill(0, this.#offset, this.#offset + padding);
      this.#offset += padding;
    }
  }
  writeInt32(value) {
    const offset = this.#prepareScalar(4);
    this.#view.setInt32(offset, value, false);
    this.#offset += 4;
  }
  writeUint32(value) {
    const offset = this.#prepareScalar(4);
    this.#view.setUint32(offset, value, false);
    this.#offset += 4;
  }
  writeBigInt64(value) {
    const offset = this.#prepareScalar(8);
    this.#view.setBigInt64(offset, value, false);
    this.#offset += 8;
  }
  writeBigUint64(value) {
    const offset = this.#prepareScalar(8);
    this.#view.setBigUint64(offset, value, false);
    this.#offset += 8;
  }
  writeFloat32(value) {
    const offset = this.#prepareScalar(4);
    this.#view.setFloat32(offset, value, false);
    this.#offset += 4;
  }
  writeFloat64(value) {
    const offset = this.#prepareScalar(8);
    this.#view.setFloat64(offset, value, false);
    this.#offset += 8;
  }
  /**
   * Ensure a scalar fits and return its starting offset without advancing.
   * Callers commit the offset only after the DataView write succeeds.
   */
  #prepareScalar(size) {
    this.#ensureCapacity(size);
    return this.#offset;
  }
  toUint8Array() {
    return this.#buffer.slice(0, this.#offset);
  }
  #ensureCapacity(additionalBytes) {
    const requiredLength = this.#offset + additionalBytes;
    if (requiredLength <= this.#buffer.length) {
      return;
    }
    let nextLength = this.#buffer.length;
    while (nextLength < requiredLength) {
      nextLength *= 2;
    }
    const nextBuffer = new Uint8Array(nextLength);
    nextBuffer.set(this.#buffer);
    this.#buffer = nextBuffer;
    this.#view = new DataView(nextBuffer.buffer);
  }
};
var UNBOUNDED_MAX_LENGTH = 4294967295;
var BaseType = class {
  name;
  constructor(name = void 0) {
    this.name = name;
  }
  encode(value, options) {
    const writer = new Writer(options?.maxDepth);
    this._write(value, writer, this.name ?? this.kind);
    return writer.toUint8Array();
  }
  decode(input, options) {
    const reader = new Reader(input, options?.maxDepth);
    const value = this._read(reader, this.name ?? this.kind);
    reader.done(this.name ?? this.kind);
    return value;
  }
  validateXdr(input, options) {
    try {
      this.decode(input, options);
      return true;
    } catch (error) {
      if (error instanceof XdrError) {
        return false;
      }
      throw error;
    }
  }
  validate(value) {
    try {
      const writer = new Writer();
      this._write(value, writer, this.name ?? this.kind);
      return true;
    } catch (error) {
      if (error instanceof XdrError) {
        return false;
      }
      throw error;
    }
  }
};
var ArrayType = class extends BaseType {
  kind = "array";
  element;
  maxLength;
  constructor(element, maxLength) {
    super();
    assertLength(maxLength, "array maxLength");
    this.element = element;
    this.maxLength = maxLength;
  }
  _read(reader, path) {
    reader.enter(path);
    try {
      const length = reader.readUint32(path);
      if (length > this.maxLength) {
        throw new XdrError(
          `${path}: array length ${length} exceeds maximum ${this.maxLength}`
        );
      }
      if (length > reader.remaining) {
        throw new XdrError(
          `${path}: array length ${length} exceeds remaining ${reader.remaining} byte(s)`
        );
      }
      return readArray(reader, length, this.element, path);
    } finally {
      reader.exit();
    }
  }
  _write(value, writer, path) {
    writer.enter(path);
    try {
      assertArray(value, path);
      if (value.length > this.maxLength) {
        throw new XdrError(
          `${path}: array length ${value.length} exceeds maximum ${this.maxLength}`
        );
      }
      writer.writeUint32(value.length);
      writeArray(value, writer, this.element, path);
    } finally {
      writer.exit();
    }
  }
};
function array(element, maxLength) {
  return new ArrayType(element, maxLength);
}
function readArray(reader, length, element, path) {
  const values = [];
  for (let i = 0; i < length; i += 1) {
    const before = reader.offset;
    const value = element._read(reader, `${path}[${i}]`);
    if (reader.offset === before) {
      throw new XdrError(
        `${path}[${i}]: element type '${element.name ?? element.kind}' consumed no input; an array element must encode to at least one byte`
      );
    }
    values.push(value);
  }
  return values;
}
function writeArray(values, writer, element, path) {
  let i = 0;
  for (const value of values) {
    const before = writer.offset;
    element._write(value, writer, `${path}[${i}]`);
    if (writer.offset === before) {
      throw new XdrError(
        `${path}[${i}]: element type '${element.name ?? element.kind}' encoded to zero bytes; an array element must encode to at least one byte`
      );
    }
    i += 1;
  }
}
var BoolType = class extends BaseType {
  kind = "bool";
  _read(reader, path) {
    const value = reader.readUint32(path);
    if (value === 0) return false;
    if (value === 1) return true;
    throw new XdrError(`${path}: invalid bool discriminant ${value}`);
  }
  _write(value, writer, path) {
    if (typeof value !== "boolean") {
      throw new XdrError(`${path}: expected boolean`);
    }
    writer.writeUint32(value ? 1 : 0);
  }
};
var BOOL_TYPE = new BoolType();
function bool() {
  return BOOL_TYPE;
}
var RESERVED_ENUM_MEMBER_NAMES = /* @__PURE__ */ new Set([
  // Assigning '__proto__' onto the schema would invoke the inherited prototype
  // setter instead of defining a member constant.
  "__proto__",
  "name",
  "kind",
  "encode",
  "decode",
  "validate",
  "_read",
  "_write",
  "nameByValue"
]);
var EnumType = class extends BaseType {
  kind = "enum";
  // Maps wire value → declared member name. Public so the generic toJson
  // walker can render numeric enums as their string names.
  nameByValue;
  #valuesSet = /* @__PURE__ */ new Set();
  constructor(name, values) {
    super(name);
    const nameByValue = /* @__PURE__ */ new Map();
    for (const [memberName, memberValue] of Object.entries(values)) {
      assertIntRange(
        memberValue,
        -2147483648,
        2147483647,
        `${name}.${memberName}`
      );
      if (this.#valuesSet.has(memberValue)) {
        throw new XdrError(`${name}: duplicate enum value ${memberValue}`);
      }
      this.#valuesSet.add(memberValue);
      nameByValue.set(memberValue, memberName);
    }
    this.nameByValue = nameByValue;
  }
  _read(reader, path) {
    const value = reader.readInt32(path);
    if (!this.#valuesSet.has(value)) {
      throw new XdrError(`${path}: unknown enum value ${value}`);
    }
    return value;
  }
  _write(value, writer, path) {
    if (typeof value !== "number" || !this.#valuesSet.has(value)) {
      throw new XdrError(`${path}: unknown enum value ${String(value)}`);
    }
    writer.writeInt32(value);
  }
};
function enumType(name, values) {
  for (const memberName of Object.getOwnPropertyNames(values)) {
    if (RESERVED_ENUM_MEMBER_NAMES.has(memberName)) {
      throw new XdrError(
        `${name}: enum member name ${memberName} collides with reserved property`
      );
    }
  }
  const schema = new EnumType(name, values);
  return Object.assign(schema, values);
}
var IntType = class extends BaseType {
  kind = "int32";
  _read(reader, path) {
    return reader.readInt32(path);
  }
  _write(value, writer, path) {
    assertIntRange(value, -2147483648, 2147483647, path);
    writer.writeInt32(value);
  }
};
function int32() {
  return new IntType();
}
var HyperType = class extends BaseType {
  kind = "int64";
  _read(reader, path) {
    return reader.readBigInt64(path);
  }
  _write(value, writer, path) {
    assertBigIntRange(value, -(1n << 63n), (1n << 63n) - 1n, path);
    writer.writeBigInt64(value);
  }
};
function int64() {
  return new HyperType();
}
var LazyType = class extends BaseType {
  kind = "lazy";
  getSchema;
  constructor(getSchema) {
    super();
    this.getSchema = getSchema;
  }
  _read(reader, path) {
    reader.enter(path);
    try {
      return this.getSchema()._read(reader, path);
    } finally {
      reader.exit();
    }
  }
  _write(value, writer, path) {
    writer.enter(path);
    try {
      this.getSchema()._write(value, writer, path);
    } finally {
      writer.exit();
    }
  }
};
function lazy(getSchema) {
  return new LazyType(() => getSchema());
}
var OpaqueType = class extends BaseType {
  constructor(length, name) {
    super(name);
    this.length = length;
    assertLength(length, "opaque length");
  }
  length;
  kind = "opaque";
  _read(reader, path) {
    const bytes = reader.readBytes(this.length, path);
    reader.skipPadding(this.length, path);
    return bytes;
  }
  _write(value, writer, path) {
    assertUint8Array(value, path);
    if (value.length !== this.length) {
      throw new XdrError(
        `${path}: expected ${this.length} byte(s), got ${value.length}`
      );
    }
    writer.writeBytes(value);
    writer.writePadding(value.length);
  }
};
function opaque(length, name) {
  return new OpaqueType(length, name);
}
var OptionType = class extends BaseType {
  kind = "option";
  element;
  constructor(element) {
    super();
    this.element = element;
  }
  _read(reader, path) {
    reader.enter(path);
    try {
      const present = BOOL_TYPE._read(reader, `${path}.present`);
      if (!present) {
        return null;
      }
      const value = this.element._read(reader, `${path}.value`);
      if (value === null) {
        throw new XdrError(
          `${path}: present option decoded to null, which is how an absent option is represented; wrap the element in a single-field struct to distinguish the two`
        );
      }
      return value;
    } finally {
      reader.exit();
    }
  }
  _write(value, writer, path) {
    writer.enter(path);
    try {
      BOOL_TYPE._write(value !== null, writer, `${path}.present`);
      if (value !== null) {
        this.element._write(value, writer, `${path}.value`);
      }
    } finally {
      writer.exit();
    }
  }
};
function option(element) {
  if (element.kind === "option") {
    throw new XdrError(
      "option: cannot nest option directly inside option, since an absent outer option and a present-but-absent inner one are both `null`; wrap the inner option in a single-field struct instead"
    );
  }
  return new OptionType(element);
}
var StringType = class extends BaseType {
  constructor(maxLength) {
    super();
    this.maxLength = maxLength;
    assertLength(maxLength, "string maxLength");
  }
  maxLength;
  kind = "string";
  _read(reader, path) {
    const length = reader.readUint32(path);
    if (length > this.maxLength) {
      throw new XdrError(
        `${path}: string byte length ${length} exceeds maximum ${this.maxLength}`
      );
    }
    const bytes = reader.readBytes(length, path);
    reader.skipPadding(length, path);
    return bytes;
  }
  _write(value, writer, path) {
    assertUint8Array(value, path);
    if (value.length > this.maxLength) {
      throw new XdrError(
        `${path}: string byte length ${value.length} exceeds maximum ${this.maxLength}`
      );
    }
    writer.writeUint32(value.length);
    writer.writeBytes(value);
    writer.writePadding(value.length);
  }
};
function string_(maxLength) {
  return new StringType(maxLength);
}
var StructType = class extends BaseType {
  kind = "struct";
  // Ordered [fieldName, schema] pairs. Public so the generic toJson/fromJson
  // walker can introspect struct shape without going through internals.
  entries;
  constructor(name, fields) {
    super(name);
    if (Object.getOwnPropertyNames(fields).includes("__proto__")) {
      throw new XdrError(
        `${name}: struct field name '__proto__' is not allowed`
      );
    }
    this.entries = Object.entries(fields);
  }
  _read(reader, path) {
    reader.enter(path);
    try {
      const value = {};
      for (const [key, schema] of this.entries) {
        value[key] = schema._read(reader, `${path}.${key}`);
      }
      return value;
    } finally {
      reader.exit();
    }
  }
  _write(value, writer, path) {
    writer.enter(path);
    try {
      if (!isPlainObject(value)) {
        throw new XdrError(`${path}: expected plain object`);
      }
      const record = value;
      for (const [key, schema] of this.entries) {
        if (!Object.prototype.hasOwnProperty.call(record, key)) {
          throw new XdrError(`${path}.${key}: missing struct field`);
        }
        schema._write(record[key], writer, `${path}.${key}`);
      }
    } finally {
      writer.exit();
    }
  }
};
function struct(name, fields) {
  return new StructType(name, fields);
}
var UIntType = class extends BaseType {
  kind = "uint32";
  _read(reader, path) {
    return reader.readUint32(path);
  }
  _write(value, writer, path) {
    assertIntRange(value, 0, 4294967295, path);
    writer.writeUint32(value);
  }
};
function uint32() {
  return new UIntType();
}
var UHyperType = class extends BaseType {
  kind = "uint64";
  _read(reader, path) {
    return reader.readBigUint64(path);
  }
  _write(value, writer, path) {
    assertBigIntRange(value, 0n, (1n << 64n) - 1n, path);
    writer.writeBigUint64(value);
  }
};
function uint64() {
  return new UHyperType();
}
var DEFAULT_CASE_NAME = "default";
var UnionType = class extends BaseType {
  kind = "union";
  // Exposed publicly so the generic toJson/fromJson walker can introspect
  // union shape (discriminator schema, case list, default arm, switch field).
  switchOn;
  cases;
  defaultArm;
  switchKey;
  #casesByDiscriminant = /* @__PURE__ */ new Map();
  constructor(name, switchOn, cases, defaultArm, switchKey) {
    super(name);
    if (switchKey === "__proto__") {
      throw new XdrError(`${name}: switchKey '__proto__' is not allowed`);
    }
    this.switchOn = switchOn;
    this.cases = cases;
    this.defaultArm = defaultArm;
    this.switchKey = switchKey;
    if (cases.length === 0 && defaultArm === void 0) {
      throw new XdrError(
        `${name}: union needs at least one case or a default arm`
      );
    }
    const names = /* @__PURE__ */ new Set();
    for (const unionCase of cases) {
      if (!switchOn.validate(unionCase.discriminant)) {
        throw new XdrError(
          `${name}.${unionCase.name}: case discriminator ${String(
            unionCase.discriminant
          )} is not a valid ${switchOn.name ?? switchOn.kind} value`
        );
      }
      if (names.has(unionCase.name)) {
        throw new XdrError(
          `${name}: duplicate union case name ${unionCase.name}`
        );
      }
      names.add(unionCase.name);
      if (this.#casesByDiscriminant.has(unionCase.discriminant)) {
        throw new XdrError(
          `${name}: duplicate union discriminator ${String(
            unionCase.discriminant
          )}`
        );
      }
      assertArmPayloadName(name, unionCase.name, unionCase.arm, switchKey);
      this.#casesByDiscriminant.set(unionCase.discriminant, unionCase);
    }
    if (defaultArm !== void 0) {
      assertArmPayloadName(name, DEFAULT_CASE_NAME, defaultArm, switchKey);
    }
  }
  _read(reader, path) {
    reader.enter(path);
    try {
      const discriminant = this.switchOn._read(
        reader,
        `${path}.${this.switchKey}`
      );
      const unionCase = this.#casesByDiscriminant.get(discriminant);
      const arm = unionCase?.arm ?? this.defaultArm;
      if (arm === void 0) {
        throw new XdrError(
          `${path}: no case for union discriminator ${String(discriminant)}`
        );
      }
      return readUnionArm(
        discriminant,
        arm,
        this.switchKey,
        reader,
        `${path}.${unionCase?.name ?? DEFAULT_CASE_NAME}`
      );
    } finally {
      reader.exit();
    }
  }
  _write(value, writer, path) {
    writer.enter(path);
    try {
      if (!isPlainObject(value) || !Object.prototype.hasOwnProperty.call(value, this.switchKey)) {
        throw new XdrError(
          `${path}: expected union object with ${this.switchKey} discriminator`
        );
      }
      const unionValue = value;
      const switchValue = unionValue[this.switchKey];
      const unionCase = this.#casesByDiscriminant.get(switchValue);
      const arm = unionCase?.arm ?? this.defaultArm;
      if (arm === void 0) {
        throw new XdrError(
          `${path}: no case for union discriminator ${String(switchValue)}`
        );
      }
      this.switchOn._write(switchValue, writer, `${path}.${this.switchKey}`);
      writeUnionArm(
        unionValue,
        arm,
        writer,
        `${path}.${unionCase?.name ?? DEFAULT_CASE_NAME}`
      );
    } finally {
      writer.exit();
    }
  }
};
function field(name, schema) {
  return { kind: "field", name, schema };
}
function case_(name, discriminant, arm) {
  return { name, discriminant, arm };
}
function union(name, options) {
  const switchKey = options.switchKey ?? "type";
  return new UnionType(
    name,
    options.switchOn,
    options.cases,
    options.defaultArm,
    switchKey
  );
}
function readUnionArm(discriminant, arm, switchKey, reader, path) {
  const result = {};
  result[switchKey] = discriminant;
  if (isFieldArm(arm)) {
    result[arm.name] = arm.schema._read(reader, `${path}.${arm.name}`);
    return result;
  }
  arm._read(reader, path);
  return result;
}
function writeUnionArm(value, arm, writer, path) {
  if (isFieldArm(arm)) {
    if (!Object.prototype.hasOwnProperty.call(value, arm.name)) {
      throw new XdrError(`${path}.${arm.name}: missing union arm payload`);
    }
    arm.schema._write(value[arm.name], writer, `${path}.${arm.name}`);
    return;
  }
  arm._write(void 0, writer, path);
}
function assertArmPayloadName(unionName, caseName, arm, switchKey) {
  if (isFieldArm(arm) && arm.name === switchKey) {
    throw new XdrError(
      `${unionName}.${caseName}: union arm payload field must not be named ${switchKey}`
    );
  }
  if (isFieldArm(arm) && arm.name === "__proto__") {
    throw new XdrError(
      `${unionName}.${caseName}: union arm payload field name '__proto__' is not allowed`
    );
  }
}
function isFieldArm(arm) {
  return "schema" in arm;
}
var VarOpaqueType = class extends BaseType {
  constructor(maxLength, name) {
    super(name);
    this.maxLength = maxLength;
    assertLength(maxLength, "varOpaque maxLength");
  }
  maxLength;
  kind = "varOpaque";
  _read(reader, path) {
    const length = reader.readUint32(path);
    if (length > this.maxLength) {
      throw new XdrError(
        `${path}: opaque length ${length} exceeds maximum ${this.maxLength}`
      );
    }
    const bytes = reader.readBytes(length, path);
    reader.skipPadding(length, path);
    return bytes;
  }
  _write(value, writer, path) {
    assertUint8Array(value, path);
    if (value.length > this.maxLength) {
      throw new XdrError(
        `${path}: opaque length ${value.length} exceeds maximum ${this.maxLength}`
      );
    }
    writer.writeUint32(value.length);
    writer.writeBytes(value);
    writer.writePadding(value.length);
  }
};
function varOpaque(maxLength, name) {
  return new VarOpaqueType(maxLength, name);
}
var VoidType = class extends BaseType {
  kind = "void";
  _read() {
    return void 0;
  }
  _write(value, _writer, path) {
    if (value !== void 0) {
      throw new XdrError(`${path}: expected void`);
    }
  }
};
function void_() {
  return new VoidType();
}

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/values/bigint-parts.js
var MASK_64 = (1n << 64n) - 1n;
var LOG10_OF_2 = 0.30103;
var DIGIT_BUDGET_SLACK = 2;
var MASK_HI_SIGNED_128 = 1n << 127n;
var MASK_HI_SIGNED_256 = 1n << 255n;
function intRange(signed, bits) {
  const width = BigInt(bits);
  if (signed) {
    const limit = 1n << width - 1n;
    return [-limit, limit - 1n];
  }
  return [0n, (1n << width) - 1n];
}
function assertBigIntFits(value, signed, bits, name) {
  const [min, max] = intRange(signed, bits);
  if (value < min || value > max) {
    throw new XdrError(`${name}: value ${value} out of range [${min}, ${max}]`);
  }
}
function assertDecimalDigitBudget(s, bits, name) {
  const maxDigits = Math.ceil(bits * LOG10_OF_2) + DIGIT_BUDGET_SLACK;
  if (s.length > maxDigits) {
    throw new XdrError(
      `${name}: decimal string length ${s.length} exceeds the ${maxDigits}-character budget for a ${bits}-bit integer`
    );
  }
}
var DECIMAL_INTEGER = /^[+-]?[0-9]+$/;
function assertDecimalString(s, name) {
  if (!DECIMAL_INTEGER.test(s)) {
    throw new XdrError(`${name}: "${s}" is not a decimal integer string`);
  }
}
function assertIntFits(value, signed, bits, name) {
  if (!Number.isInteger(value)) {
    throw new XdrError(`${name}: value ${value} is not an integer`);
  }
  const max = signed ? 2 ** (bits - 1) - 1 : 2 ** bits - 1;
  const min = signed ? -2147483648 : 0;
  if (value < min || value > max) {
    throw new XdrError(`${name}: value ${value} out of range [${min}, ${max}]`);
  }
}
function bigIntTo128Parts(value, signed) {
  const unsigned = signed && value < 0n ? value + MASK_HI_SIGNED_128 * 2n : value;
  const lo = unsigned & MASK_64;
  const hiBits = unsigned >> 64n & MASK_64;
  const hi = signed ? toSigned64(hiBits) : hiBits;
  return { hi, lo };
}
function partsTo128BigInt(parts, signed) {
  const hi = signed ? to64Bits(parts.hi) : parts.hi;
  const combined = hi << 64n | parts.lo & MASK_64;
  return signed && combined >= MASK_HI_SIGNED_128 ? combined - MASK_HI_SIGNED_128 * 2n : combined;
}
function bigIntTo256Parts(value, signed) {
  const unsigned = signed && value < 0n ? value + MASK_HI_SIGNED_256 * 2n : value;
  const loLo = unsigned & MASK_64;
  const loHi = unsigned >> 64n & MASK_64;
  const hiLo = unsigned >> 128n & MASK_64;
  const hiHiBits = unsigned >> 192n & MASK_64;
  const hiHi = signed ? toSigned64(hiHiBits) : hiHiBits;
  return { hiHi, hiLo, loHi, loLo };
}
function partsTo256BigInt(parts, signed) {
  const hiHi = signed ? to64Bits(parts.hiHi) : parts.hiHi;
  const combined = hiHi << 192n | (parts.hiLo & MASK_64) << 128n | (parts.loHi & MASK_64) << 64n | parts.loLo & MASK_64;
  return signed && combined >= MASK_HI_SIGNED_256 ? combined - MASK_HI_SIGNED_256 * 2n : combined;
}
function toSigned64(bits) {
  return bits >= 1n << 63n ? bits - (1n << 64n) : bits;
}
function to64Bits(value) {
  return value < 0n ? value + (1n << 64n) : value;
}

// node_modules/uint8array-extras/index.js
var objectToString = Object.prototype.toString;
var uint8ArrayStringified = "[object Uint8Array]";
var arrayBufferStringified = "[object ArrayBuffer]";
function isType(value, typeConstructor, typeStringified) {
  if (!value) {
    return false;
  }
  if (value.constructor === typeConstructor) {
    return true;
  }
  return objectToString.call(value) === typeStringified;
}
function isUint8Array(value) {
  return isType(value, Uint8Array, uint8ArrayStringified);
}
function isArrayBuffer(value) {
  return isType(value, ArrayBuffer, arrayBufferStringified);
}
function isUint8ArrayOrArrayBuffer(value) {
  return isUint8Array(value) || isArrayBuffer(value);
}
function toUint8ArrayIfArrayBuffer(value) {
  return isArrayBuffer(value) ? new Uint8Array(value) : value;
}
function assertUint8ArrayOrArrayBuffer(value) {
  if (!isUint8ArrayOrArrayBuffer(value)) {
    throw new TypeError(`Expected \`Uint8Array\` or \`ArrayBuffer\`, got \`${typeof value}\``);
  }
}
function concatUint8Arrays(arrays, totalLength) {
  if (arrays.length === 0) {
    return new Uint8Array(0);
  }
  totalLength ??= arrays.reduce((accumulator, currentValue) => accumulator + currentValue.byteLength, 0);
  const returnValue = new Uint8Array(totalLength);
  let offset = 0;
  for (let array2 of arrays) {
    assertUint8ArrayOrArrayBuffer(array2);
    array2 = toUint8ArrayIfArrayBuffer(array2);
    returnValue.set(array2, offset);
    offset += array2.length;
  }
  return returnValue;
}
function areUint8ArraysEqual(a, b) {
  assertUint8ArrayOrArrayBuffer(a);
  assertUint8ArrayOrArrayBuffer(b);
  a = toUint8ArrayIfArrayBuffer(a);
  b = toUint8ArrayIfArrayBuffer(b);
  if (a === b) {
    return true;
  }
  if (a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
}
function compareUint8Arrays(a, b) {
  assertUint8ArrayOrArrayBuffer(a);
  assertUint8ArrayOrArrayBuffer(b);
  a = toUint8ArrayIfArrayBuffer(a);
  b = toUint8ArrayIfArrayBuffer(b);
  const length = Math.min(a.length, b.length);
  for (let index = 0; index < length; index++) {
    const diff = a[index] - b[index];
    if (diff !== 0) {
      return Math.sign(diff);
    }
  }
  return Math.sign(a.length - b.length);
}
var cachedDecoders = {
  utf8: new globalThis.TextDecoder("utf8")
};
function uint8ArrayToString(array2, encoding = "utf8") {
  assertUint8ArrayOrArrayBuffer(array2);
  cachedDecoders[encoding] ??= new globalThis.TextDecoder(encoding);
  return cachedDecoders[encoding].decode(array2);
}
function assertString(value) {
  if (typeof value !== "string") {
    throw new TypeError(`Expected \`string\`, got \`${typeof value}\``);
  }
}
var cachedEncoder = new globalThis.TextEncoder();
function stringToUint8Array(string) {
  assertString(string);
  return cachedEncoder.encode(string);
}
var byteToHexLookupTable = Array.from({ length: 256 }, (_, index) => index.toString(16).padStart(2, "0"));
function uint8ArrayToHex(array2) {
  assertUint8ArrayOrArrayBuffer(array2);
  array2 = toUint8ArrayIfArrayBuffer(array2);
  let hexString = "";
  for (let index = 0; index < array2.length; index++) {
    hexString += byteToHexLookupTable[array2[index]];
  }
  return hexString;
}
var hexToDecimalLookupTable = {
  0: 0,
  1: 1,
  2: 2,
  3: 3,
  4: 4,
  5: 5,
  6: 6,
  7: 7,
  8: 8,
  9: 9,
  a: 10,
  b: 11,
  c: 12,
  d: 13,
  e: 14,
  f: 15,
  A: 10,
  B: 11,
  C: 12,
  D: 13,
  E: 14,
  F: 15
};
function hexToUint8Array(hexString) {
  assertString(hexString);
  if (hexString.length % 2 !== 0) {
    throw new Error("Invalid Hex string length.");
  }
  const resultLength = hexString.length / 2;
  const bytes = new Uint8Array(resultLength);
  for (let index = 0; index < resultLength; index++) {
    const highNibble = hexToDecimalLookupTable[hexString[index * 2]];
    const lowNibble = hexToDecimalLookupTable[hexString[index * 2 + 1]];
    if (highNibble === void 0 || lowNibble === void 0) {
      throw new Error(`Invalid Hex character encountered at position ${index * 2}`);
    }
    bytes[index] = highNibble << 4 | lowNibble;
  }
  return bytes;
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/util/base64.js
function base64ToUint8Array(base64) {
  if (typeof base64 !== "string") {
    throw new TypeError(`Expected \`string\`, got \`${typeof base64}\``);
  }
  const normalized = base64.includes("-") || base64.includes("_") ? base64.replace(/-/g, "+").replace(/_/g, "/") : base64;
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
var ENCODE_CHUNK_SIZE = 65535;
function uint8ArrayToBase64(bytes) {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError(`Expected \`Uint8Array\`, got \`${typeof bytes}\``);
  }
  let base64 = "";
  for (let i = 0; i < bytes.length; i += ENCODE_CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + ENCODE_CHUNK_SIZE);
    base64 += btoa(
      String.fromCharCode.apply(null, chunk)
    );
  }
  return base64;
}

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/values/xdr-string.js
var HEX = "0123456789abcdef";
var XdrString = class _XdrString {
  bytes;
  /**
   * A string input is UTF-8 encoded. A lone surrogate (for example from
   * a `slice()` that cuts a surrogate pair) encodes as U+FFFD with no
   * error. Check `String.prototype.isWellFormed()` (ES2024) first when the
   * input can be cut text.
   */
  constructor(input) {
    if (input instanceof _XdrString) {
      this.bytes = input.bytes.slice();
    } else if (typeof input === "string") {
      this.bytes = new TextEncoder().encode(input);
    } else if (input instanceof Uint8Array) {
      this.bytes = input;
    } else {
      throw new TypeError(
        "XdrString: expected string, Uint8Array, or XdrString"
      );
    }
  }
  get length() {
    return this.bytes.length;
  }
  /**
   * Strict UTF-8 decode. Throws if the bytes aren't valid UTF-8.
   * Use this when you know the content is text and want to fail loudly
   * if a binary payload sneaks in. Note that implicit JS string coercion
   * (e.g. template literals) calls the lenient `toString()` instead.
   */
  toStringStrict() {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      this.bytes
    );
  }
  /**
   * Lenient UTF-8 decode. Invalid sequences are replaced with U+FFFD, but no error is thrown. Use this when you want to be resilient to binary payloads
   * and just want something readable out of the bytes, even if it's not the
   * original intended string.
   */
  toString() {
    return new TextDecoder("utf-8", { fatal: false, ignoreBOM: true }).decode(
      this.bytes
    );
  }
  /**
   * Best-effort decode. Returns a JS string if the bytes are valid UTF-8,
   * otherwise returns the raw bytes. Lets callers pattern-match on what
   * came back without try/catch.
   */
  asStringOrBytes() {
    try {
      return this.toStringStrict();
    } catch {
      return this.bytes;
    }
  }
  /**
   * SEP-0051 escape form — printable ASCII passes through, control bytes
   * and high bytes are escaped (`\0` `\t` `\n` `\r` `\\` `\xNN`). Suitable
   * for log lines and JSON embedding; reversible via `XdrString.fromJson`.
   */
  toJson() {
    let out = "";
    for (let i = 0; i < this.bytes.length; i += 1) {
      const b = this.bytes[i];
      switch (b) {
        case 0:
          out += "\\0";
          break;
        case 9:
          out += "\\t";
          break;
        case 10:
          out += "\\n";
          break;
        case 13:
          out += "\\r";
          break;
        case 92:
          out += "\\\\";
          break;
        default:
          if (b >= 32 && b <= 126) {
            out += String.fromCharCode(b);
          } else {
            out += "\\x" + HEX[b >> 4 & 15] + HEX[b & 15];
          }
      }
    }
    return out;
  }
  /**
   * JavaScript-standard `JSON.stringify` hook — delegates to {@link toJson};
   * call that instead. (Duplicated from `XdrValue` because `XdrString` does
   * not extend it.)
   */
  toJSON() {
    return this.toJson();
  }
  /** Inverse of `toJson` — parse a SEP-0051 escape string to an XdrString. */
  static fromJson(escaped) {
    const out = [];
    for (let i = 0; i < escaped.length; i += 1) {
      const ch = escaped.charCodeAt(i);
      if (ch === 92) {
        const next = escaped.charCodeAt(i + 1);
        switch (next) {
          case 92:
            out.push(92);
            i += 1;
            break;
          case 48:
            out.push(0);
            i += 1;
            break;
          case 116:
            out.push(9);
            i += 1;
            break;
          case 110:
            out.push(10);
            i += 1;
            break;
          case 114:
            out.push(13);
            i += 1;
            break;
          case 120:
          case 88: {
            if (i + 3 >= escaped.length) {
              throw new XdrError(
                `XdrString: truncated \\x escape at index ${i}`
              );
            }
            const hi = hexDigit(escaped.charCodeAt(i + 2));
            const lo = hexDigit(escaped.charCodeAt(i + 3));
            if (hi < 0 || lo < 0) {
              throw new XdrError(
                `XdrString: invalid \\x escape "${escaped.slice(i, i + 4)}"`
              );
            }
            out.push(hi << 4 | lo);
            i += 3;
            break;
          }
          default:
            throw new XdrError(
              `XdrString: unsupported escape \\${escaped[i + 1] ?? ""}`
            );
        }
      } else if (ch >= 32 && ch <= 126) {
        out.push(ch);
      } else {
        throw new XdrError(
          `XdrString: non-ASCII char (code 0x${ch.toString(16)}) at index ${i}`
        );
      }
    }
    return new _XdrString(Uint8Array.from(out));
  }
  equals(other) {
    if (this === other) return true;
    if (!(other instanceof _XdrString)) return false;
    return areUint8ArraysEqual(this.bytes, other.bytes);
  }
};
function hexDigit(code) {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 65 + 10;
  if (code >= 97 && code <= 102) return code - 97 + 10;
  return -1;
}
var XdrStringType = class extends BaseType {
  kind = "string";
  maxLength;
  #inner;
  constructor(maxLength) {
    super();
    this.maxLength = maxLength;
    this.#inner = string_(maxLength);
  }
  _read(reader, path) {
    return new XdrString(this.#inner._read(reader, path));
  }
  _write(value, writer, path) {
    if (!(value instanceof XdrString) && typeof value !== "string" && !(value instanceof Uint8Array)) {
      throw new XdrError(`${path}: expected string, Uint8Array, or XdrString`);
    }
    const xs = value instanceof XdrString ? value : new XdrString(value);
    this.#inner._write(xs.bytes, writer, path);
  }
};
function xdrString(maxLength) {
  return new XdrStringType(maxLength);
}

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/values/json-names.js
function snakeCase(input) {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    const prev = i > 0 ? input[i - 1] : "";
    const next = i + 1 < input.length ? input[i + 1] : "";
    const isCamelBoundary = isUpperAscii(ch) && (isLowerAscii(prev) || isDigitAscii(prev));
    const isAcronymBoundary = isUpperAscii(ch) && isUpperAscii(prev) && isLowerAscii(next);
    if (i > 0 && (isCamelBoundary || isAcronymBoundary)) out += "_";
    out += ch.toLowerCase();
  }
  return out;
}
var RUST_KEYWORD_FIELDS = /* @__PURE__ */ new Set([
  "type",
  "ref",
  "move",
  "box",
  "self",
  "match",
  "loop",
  "fn",
  "mod",
  "in",
  "as"
]);
function structFieldJsonName(field2) {
  return snakeCase(field2);
}
function legacyStructFieldJsonName(field2) {
  const name = snakeCase(field2);
  return RUST_KEYWORD_FIELDS.has(name) ? `${name}_` : void 0;
}
var ENUM_NAME_CACHE = /* @__PURE__ */ new WeakMap();
var UNION_NAME_CACHE = /* @__PURE__ */ new WeakMap();
var ACCEPTED_KEY_CACHE = /* @__PURE__ */ new WeakMap();
function acceptedStructJsonKeys(entries) {
  const cached = ACCEPTED_KEY_CACHE.get(entries);
  if (cached) return cached;
  const accepted = /* @__PURE__ */ new Set();
  for (const [k] of entries) {
    accepted.add(structFieldJsonName(k));
    const legacy = legacyStructFieldJsonName(k);
    if (legacy !== void 0) accepted.add(legacy);
  }
  ACCEPTED_KEY_CACHE.set(entries, accepted);
  return accepted;
}
function enumJsonNames(memberPrefix, nameByValue) {
  const cached = ENUM_NAME_CACHE.get(nameByValue);
  if (cached) return cached;
  const bySource = /* @__PURE__ */ new Map();
  const byJson = /* @__PURE__ */ new Map();
  for (const member of nameByValue.values()) {
    const stripped = memberPrefix && member.startsWith(memberPrefix) ? member.slice(memberPrefix.length) : member;
    const jsonName = snakeCase(stripped);
    bySource.set(member, jsonName);
    byJson.set(jsonName, member);
  }
  const result = { bySource, byJson };
  ENUM_NAME_CACHE.set(nameByValue, result);
  return result;
}
function unionCaseNames(schema) {
  const cached = UNION_NAME_CACHE.get(schema);
  if (cached) return cached;
  const result = buildUnionCaseNames(schema);
  UNION_NAME_CACHE.set(schema, result);
  return result;
}
function buildUnionCaseNames(schema) {
  const switchOn = schema.switchOn;
  const bySource = /* @__PURE__ */ new Map();
  const byJson = /* @__PURE__ */ new Map();
  if (switchOn.kind === "enum" && switchOn.nameByValue) {
    const enumNames = enumJsonNames(
      switchOn.memberPrefix,
      switchOn.nameByValue
    );
    for (const c of schema.cases) {
      const member = switchOn.nameByValue.get(c.discriminant);
      const jsonName = (member && enumNames.bySource.get(member)) ?? snakeCase(c.name);
      bySource.set(c.name, jsonName);
      byJson.set(jsonName, c.name);
    }
    return { bySource, byJson };
  }
  if (switchOn.kind === "int32" || switchOn.kind === "uint32") {
    for (const c of schema.cases) {
      const jsonName = typeof c.discriminant === "number" ? `v${c.discriminant}` : snakeCase(c.name);
      bySource.set(c.name, jsonName);
      byJson.set(jsonName, c.name);
    }
    return { bySource, byJson };
  }
  for (const c of schema.cases) {
    const jsonName = snakeCase(c.name);
    bySource.set(c.name, jsonName);
    byJson.set(jsonName, c.name);
  }
  return { bySource, byJson };
}
function isLowerAscii(ch) {
  return ch >= "a" && ch <= "z";
}
function isUpperAscii(ch) {
  return ch >= "A" && ch <= "Z";
}
function isDigitAscii(ch) {
  return ch >= "0" && ch <= "9";
}

// node_modules/@exodus/bytes/assert.js
function assertEmptyRest(rest) {
  if (Object.keys(rest).length > 0) throw new TypeError("Unexpected extra options");
}
var TypedArray = Object.getPrototypeOf(Uint8Array);

// node_modules/@exodus/bytes/fallback/platform.native.js
var { Buffer } = globalThis;
var haveNativeBuffer = Buffer && !Buffer.TYPED_ARRAY_SUPPORT;
var nativeBuffer = haveNativeBuffer ? Buffer : null;
var isHermes = /* @__PURE__ */ (() => !!globalThis.HermesInternal)();
var isDeno = /* @__PURE__ */ (() => !!globalThis.Deno)();
var isNative = (x) => x && (haveNativeBuffer || `${x}`.includes("[native code]"));
if (!haveNativeBuffer && isNative(() => {
})) isNative = () => false;
var nativeEncoder = /* @__PURE__ */ (() => isNative(globalThis.TextEncoder) ? new TextEncoder() : null)();
var nativeDecoder = /* @__PURE__ */ (() => isNative(globalThis.TextDecoder) ? new TextDecoder("utf-8", { ignoreBOM: true }) : null)();
var nativeDecoderLatin1 = /* @__PURE__ */ (() => {
  if (nativeDecoder) {
    try {
      return new TextDecoder("latin1", { ignoreBOM: true });
    } catch {
    }
  }
  return null;
})();

// node_modules/@exodus/bytes/fallback/_utils.js
var Buffer2 = /* @__PURE__ */ (() => globalThis.Buffer)();
function assertU8(arg) {
  if (arg && arg instanceof Uint8Array) return;
  throw new TypeError("Expected an Uint8Array");
}
var E_STRING = "Input is not a string";
function fromUint8(arr, format) {
  switch (format) {
    case "uint8":
      if (arr.constructor !== Uint8Array) throw new Error("Unexpected");
      return arr;
    case "arraybuffer":
      if (arr.byteLength !== arr.buffer.byteLength) throw new Error("Unexpected");
      return arr.buffer;
    case "buffer":
      if (arr.length <= 64) return Buffer2.from(arr);
      return Buffer2.from(arr.buffer, arr.byteOffset, arr.byteLength);
  }
  throw new TypeError("Unexpected format");
}

// node_modules/@exodus/bytes/fallback/latin1.js
var atob2 = /* @__PURE__ */ (() => globalThis.atob)();
var web64 = /* @__PURE__ */ (() => Uint8Array.prototype.toBase64)();
var maxFunctionArgs = 8192;
var useLatin1atob = web64 && atob2;
function decodeLatin1(arr, start = 0, stop = arr.length) {
  start |= 0;
  stop |= 0;
  const total = stop - start;
  if (total === 0) return "";
  if (useLatin1atob && total >= 256 && total < 1e8 && arr.toBase64 === web64 && arr.BYTES_PER_ELEMENT === 1) {
    const sliced2 = start === 0 && stop === arr.length ? arr : arr.subarray(start, stop);
    return atob2(sliced2.toBase64());
  }
  if (total > maxFunctionArgs) {
    let prefix = "";
    for (let i = start; i < stop; ) {
      const i1 = Math.min(stop, i + maxFunctionArgs);
      prefix += String.fromCharCode.apply(String, arr.subarray(i, i1));
      i = i1;
    }
    return prefix;
  }
  const sliced = start === 0 && stop === arr.length ? arr : arr.subarray(start, stop);
  return String.fromCharCode.apply(String, sliced);
}
var decodeAscii = nativeBuffer ? (a) => (
  // Buffer is faster on Node.js (but only for long enough data), if we know that output is ascii
  a.byteLength >= 768 && !isDeno ? nativeBuffer.from(a.buffer, a.byteOffset, a.byteLength).latin1Slice(0, a.byteLength) : nativeDecoder.decode(a)
) : nativeDecoderLatin1 ? (a) => nativeDecoderLatin1.decode(a) : (a) => decodeLatin1(
  a instanceof Uint8Array ? a : new Uint8Array(a.buffer, a.byteOffset, a.byteLength)
);
var useEncodeInto = /* @__PURE__ */ (() => isHermes && nativeEncoder?.encodeInto)();
var encodeAscii = useEncodeInto ? (str, ERR) => {
  const codes = new Uint8Array(str.length + 4);
  const info = nativeEncoder.encodeInto(str, codes);
  if (info.read !== str.length || info.written !== str.length) throw new SyntaxError(ERR);
  return codes.subarray(0, str.length);
} : nativeBuffer ? (str, ERR) => {
  const codes = nativeBuffer.from(str, "utf8");
  if (codes.length !== str.length) throw new SyntaxError(ERR);
  return new Uint8Array(codes.buffer, codes.byteOffset, codes.byteLength);
} : (str, ERR) => {
  const codes = nativeEncoder.encode(str);
  if (codes.length !== str.length) throw new SyntaxError(ERR);
  return codes;
};

// node_modules/@exodus/bytes/fallback/base32.js
var BASE32_HELPERS = [{}, {}, {}];
var BASE32_ALPHABETS = [
  [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"],
  // RFC 4648, #6
  [..."0123456789ABCDEFGHIJKLMNOPQRSTUV"],
  // RFC 4648, #7
  [..."0123456789ABCDEFGHJKMNPQRSTVWXYZ"]
  // Crockford, base (see extra below in fromMap)
];
var E_CHAR = "Invalid character in base32 input";
var E_PADDING = "Invalid base32 padding";
var E_LENGTH = "Invalid base32 length";
var E_LAST = "Invalid last chunk";
var useTemplates = isHermes;
function toBase32(arr, mode, padding) {
  assertU8(arr);
  const fullChunks = Math.floor(arr.length / 5);
  const fullChunksBytes = fullChunks * 5;
  let o = "";
  let i = 0;
  const alphabet = BASE32_ALPHABETS[mode];
  const helpers = BASE32_HELPERS[mode];
  if (!helpers.pairs) {
    helpers.pairs = [];
    if (nativeDecoder) {
      helpers.codepairs = new Uint16Array(32 * 32);
      const u16 = helpers.codepairs;
      const u8 = new Uint8Array(u16.buffer, u16.byteOffset, u16.byteLength);
      for (let i2 = 0; i2 < 32; i2++) {
        const ic = alphabet[i2].charCodeAt(0);
        for (let j = 0; j < 32; j++) u8[i2 << 6 | j << 1] = u8[j << 6 | (i2 << 1) + 1] = ic;
      }
    } else {
      const p = helpers.pairs;
      for (let i2 = 0; i2 < 32; i2++) {
        for (let j = 0; j < 32; j++) p.push(`${alphabet[i2]}${alphabet[j]}`);
      }
    }
  }
  const { pairs, codepairs } = helpers;
  if (nativeDecoder) {
    const oa = new Uint16Array(fullChunks * 4);
    for (let j = 0; i < fullChunksBytes; i += 5) {
      const a = arr[i];
      const b = arr[i + 1];
      const c = arr[i + 2];
      const d = arr[i + 3];
      const e = arr[i + 4];
      const x0 = a << 2 | b >> 6;
      const x1 = (b & 63) << 4 | c >> 4;
      const x2 = (c & 15) << 6 | d >> 2;
      const x3 = (d & 3) << 8 | e;
      oa[j] = codepairs[x0];
      oa[j + 1] = codepairs[x1];
      oa[j + 2] = codepairs[x2];
      oa[j + 3] = codepairs[x3];
      j += 4;
    }
    o = decodeAscii(oa);
  } else if (useTemplates) {
    for (; i < fullChunksBytes; i += 5) {
      const a = arr[i];
      const b = arr[i + 1];
      const c = arr[i + 2];
      const d = arr[i + 3];
      const e = arr[i + 4];
      const x0 = a << 2 | b >> 6;
      const x1 = (b & 63) << 4 | c >> 4;
      const x2 = (c & 15) << 6 | d >> 2;
      const x3 = (d & 3) << 8 | e;
      o += `${pairs[x0]}${pairs[x1]}${pairs[x2]}${pairs[x3]}`;
    }
  } else {
    for (; i < fullChunksBytes; i += 5) {
      const a = arr[i];
      const b = arr[i + 1];
      const c = arr[i + 2];
      const d = arr[i + 3];
      const e = arr[i + 4];
      const x0 = a << 2 | b >> 6;
      const x1 = (b & 63) << 4 | c >> 4;
      const x2 = (c & 15) << 6 | d >> 2;
      const x3 = (d & 3) << 8 | e;
      o += pairs[x0];
      o += pairs[x1];
      o += pairs[x2];
      o += pairs[x3];
    }
  }
  let carry = 0;
  let shift = 3;
  for (; i < arr.length; i++) {
    const x = arr[i];
    o += alphabet[carry | x >> shift];
    if (shift >= 5) {
      shift -= 5;
      o += alphabet[x >> shift & 31];
    }
    carry = x << 5 - shift & 31;
    shift += 3;
  }
  if (shift !== 3) o += alphabet[carry];
  if (padding) o += ["", "======", "====", "===", "="][arr.length - fullChunksBytes];
  return o;
}
var mapSize = nativeEncoder ? 128 : 65536;
function fromBase32(str, mode) {
  let inputLength = str.length;
  while (str[inputLength - 1] === "=") inputLength--;
  const paddingLength2 = str.length - inputLength;
  const tailLength = inputLength % 8;
  const mainLength = inputLength - tailLength;
  if (![0, 2, 4, 5, 7].includes(tailLength)) throw new SyntaxError(E_LENGTH);
  if (paddingLength2 > 7 || paddingLength2 !== 0 && str.length % 8 !== 0) {
    throw new SyntaxError(E_PADDING);
  }
  const alphabet = BASE32_ALPHABETS[mode];
  const helpers = BASE32_HELPERS[mode];
  if (!helpers.fromMap) {
    helpers.fromMap = new Int8Array(mapSize).fill(-1);
    const m2 = helpers.fromMap;
    alphabet.forEach((c, i2) => {
      m2[c.charCodeAt(0)] = m2[c.toLowerCase().charCodeAt(0)] = i2;
    });
    if (mode === 2) {
      m2[73] = m2[76] = m2[105] = m2[108] = m2[49];
      m2[79] = m2[111] = m2[48];
    }
  }
  const m = helpers.fromMap;
  const arr = new Uint8Array(Math.floor(inputLength * 5 / 8));
  let at = 0;
  let i = 0;
  if (nativeEncoder) {
    const codes = encodeAscii(str, E_CHAR);
    for (; i < mainLength; i += 8) {
      const x0 = codes[i];
      const x1 = codes[i + 1];
      const x2 = codes[i + 2];
      const x3 = codes[i + 3];
      const x4 = codes[i + 4];
      const x5 = codes[i + 5];
      const x6 = codes[i + 6];
      const x7 = codes[i + 7];
      const a = m[x0] << 15 | m[x1] << 10 | m[x2] << 5 | m[x3];
      const b = m[x4] << 15 | m[x5] << 10 | m[x6] << 5 | m[x7];
      if (a < 0 || b < 0) throw new SyntaxError(E_CHAR);
      arr[at] = a >> 12;
      arr[at + 1] = a >> 4 & 255;
      arr[at + 2] = a << 4 & 255 | b >> 16;
      arr[at + 3] = b >> 8 & 255;
      arr[at + 4] = b & 255;
      at += 5;
    }
  } else {
    for (; i < mainLength; i += 8) {
      const x0 = str.charCodeAt(i);
      const x1 = str.charCodeAt(i + 1);
      const x2 = str.charCodeAt(i + 2);
      const x3 = str.charCodeAt(i + 3);
      const x4 = str.charCodeAt(i + 4);
      const x5 = str.charCodeAt(i + 5);
      const x6 = str.charCodeAt(i + 6);
      const x7 = str.charCodeAt(i + 7);
      const a = m[x0] << 15 | m[x1] << 10 | m[x2] << 5 | m[x3];
      const b = m[x4] << 15 | m[x5] << 10 | m[x6] << 5 | m[x7];
      if (a < 0 || b < 0) throw new SyntaxError(E_CHAR);
      arr[at] = a >> 12;
      arr[at + 1] = a >> 4 & 255;
      arr[at + 2] = a << 4 & 255 | b >> 16;
      arr[at + 3] = b >> 8 & 255;
      arr[at + 4] = b & 255;
      at += 5;
    }
  }
  if (tailLength < 2) return arr;
  const ab = m[str.charCodeAt(i++)] << 5 | m[str.charCodeAt(i++)];
  if (ab < 0) throw new SyntaxError(E_CHAR);
  arr[at++] = ab >> 2;
  if (tailLength < 4) {
    if (ab & 3) throw new SyntaxError(E_LAST);
    return arr;
  }
  const cd = m[str.charCodeAt(i++)] << 5 | m[str.charCodeAt(i++)];
  if (cd < 0) throw new SyntaxError(E_CHAR);
  arr[at++] = ab << 6 & 255 | cd >> 4;
  if (tailLength < 5) {
    if (cd & 15) throw new SyntaxError(E_LAST);
    return arr;
  }
  const e = m[str.charCodeAt(i++)];
  if (e < 0) throw new SyntaxError(E_CHAR);
  arr[at++] = cd << 4 & 255 | e >> 1;
  if (tailLength < 7) {
    if (e & 1) throw new SyntaxError(E_LAST);
    return arr;
  }
  const fg = m[str.charCodeAt(i++)] << 5 | m[str.charCodeAt(i++)];
  if (fg < 0) throw new SyntaxError(E_CHAR);
  arr[at++] = e << 7 & 255 | fg >> 3;
  if (fg & 7) throw new SyntaxError(E_LAST);
  return arr;
}

// node_modules/@exodus/bytes/base32.js
function fromBase32common(str, mode, padding, format, rest) {
  if (typeof str !== "string") throw new TypeError(E_STRING);
  if (rest !== null) assertEmptyRest(rest);
  if (padding === true) {
    if (str.length % 8 !== 0) throw new SyntaxError(E_PADDING);
  } else if (padding === false) {
    if (str.endsWith("=")) throw new SyntaxError("Did not expect padding in base32 input");
  } else if (padding !== "both") {
    throw new TypeError("Invalid padding option");
  }
  return fromUint8(fromBase32(str, mode), format);
}
var fromBase32wrap = (mode) => (str, options) => {
  if (!options) return fromBase32common(str, mode, "both", "uint8", null);
  const { format = "uint8", padding = "both", ...rest } = options;
  return fromBase32common(str, mode, padding, format, rest);
};
var fromBase322 = fromBase32wrap(0);
var fromBase32hex = fromBase32wrap(1);
var fromBase32crockford = fromBase32wrap(2);
var toBase322 = (arr, { padding = false } = {}) => toBase32(arr, 0, padding);

// node_modules/@stellar/stellar-sdk/lib/esm/base/util/checksum.js
function verifyChecksum(expected, actual) {
  if (expected.length !== actual.length) {
    return false;
  }
  if (expected.length === 0) {
    return true;
  }
  for (let i = 0; i < expected.length; i += 1) {
    if (expected[i] !== actual[i]) {
      return false;
    }
  }
  return true;
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/strkey.js
var versionBytes = {
  ed25519PublicKey: 6 << 3,
  // G (when encoded in base32)
  ed25519SecretSeed: 18 << 3,
  // S
  med25519PublicKey: 12 << 3,
  // M
  preAuthTx: 19 << 3,
  // T
  sha256Hash: 23 << 3,
  // X
  signedPayload: 15 << 3,
  // P
  contract: 2 << 3,
  // C
  liquidityPool: 11 << 3,
  // L
  claimableBalance: 1 << 3,
  // B
  muxedContract: 22 << 3
  // W
};
var strkeyTypes = {
  G: "ed25519PublicKey",
  S: "ed25519SecretSeed",
  M: "med25519PublicKey",
  T: "preAuthTx",
  X: "sha256Hash",
  P: "signedPayload",
  C: "contract",
  L: "liquidityPool",
  B: "claimableBalance",
  W: "muxedContract"
};
function hasVersionByteName(versionByteName) {
  return Object.prototype.hasOwnProperty.call(versionBytes, versionByteName);
}
function encodedLengthRange(name) {
  switch (name) {
    case "ed25519PublicKey":
    case "ed25519SecretSeed":
    case "preAuthTx":
    case "sha256Hash":
    case "contract":
    case "liquidityPool":
      return [56, 56];
    case "claimableBalance":
      return [58, 58];
    case "med25519PublicKey":
    case "muxedContract":
      return [69, 69];
    case "signedPayload":
      return [56, 165];
  }
}
function hasValidStrkeyFormat(versionByteName, encoded) {
  if (!hasVersionByteName(versionByteName)) {
    return false;
  }
  const [minLen, maxLen] = encodedLengthRange(versionByteName);
  return encoded.length >= minLen && encoded.length <= maxLen;
}
function strkeyFormatError(versionByteName, encoded) {
  if (!hasVersionByteName(versionByteName)) {
    return new Error(
      `${versionByteName} is not a valid version byte name. Expected one of ${Object.keys(versionBytes).join(", ")}`
    );
  }
  const [minLen, maxLen] = encodedLengthRange(versionByteName);
  return new Error(
    `invalid encoded string length: expected ${minLen === maxLen ? minLen : `${minLen}-${maxLen}`}, got ${encoded.length}`
  );
}
function assertSignedPayloadFraming(data) {
  if (data.length < 32 + 4) {
    throw new Error("signed payload: too short to carry a payload length");
  }
  const declared = new DataView(
    data.buffer,
    data.byteOffset,
    data.byteLength
  ).getUint32(32);
  if (declared < 1 || declared > 64) {
    throw new Error(`signed payload: declared length ${declared} outside 1-64`);
  }
  const framed = 32 + 4 + Math.ceil(declared / 4) * 4;
  if (data.length !== framed) {
    throw new Error(
      `signed payload: declared length ${declared} needs ${framed} bytes, got ${data.length}`
    );
  }
  for (let i = 32 + 4 + declared; i < data.length; i++) {
    if (data[i] !== 0) {
      throw new Error("signed payload: non-zero padding");
    }
  }
}
function assertClaimableBalanceDiscriminant(data) {
  if (data[0] !== 0) {
    throw new Error(
      `claimable balance: unknown discriminant ${data[0]}, expected 0 (CLAIMABLE_BALANCE_ID_TYPE_V0)`
    );
  }
}
var StrKey = class {
  static types = strkeyTypes;
  /**
   * Encodes `data` to strkey ed25519 public key.
   *
   * @param data - raw data to encode
   */
  static encodeEd25519PublicKey(data) {
    return encodeCheck("ed25519PublicKey", data);
  }
  /**
   * Decodes strkey ed25519 public key to raw data.
   *
   * If the parameter is a muxed account key ("M..."), this will only encode it
   * as a basic Ed25519 key (as if in "G..." format).
   *
   * @param data - "G..." (or "M...") key representation to decode
   */
  static decodeEd25519PublicKey(data) {
    return decodeCheck("ed25519PublicKey", data);
  }
  /**
   * Returns true if the given Stellar public key is a valid ed25519 public key.
   *
   * @param publicKey - public key to check
   */
  static isValidEd25519PublicKey(publicKey) {
    return isValid("ed25519PublicKey", publicKey);
  }
  /**
   * Encodes data to strkey ed25519 seed.
   *
   * @param data - data to encode
   */
  static encodeEd25519SecretSeed(data) {
    return encodeCheck("ed25519SecretSeed", data);
  }
  /**
   * Decodes strkey ed25519 seed to raw data.
   *
   * @param address - data to decode
   */
  static decodeEd25519SecretSeed(address) {
    return decodeCheck("ed25519SecretSeed", address);
  }
  /**
   * Returns true if the given Stellar secret key is a valid ed25519 secret seed.
   *
   * @param seed - seed to check
   */
  static isValidEd25519SecretSeed(seed) {
    return isValid("ed25519SecretSeed", seed);
  }
  /**
   * Encodes data to strkey med25519 public key.
   *
   * @param data - data to encode
   */
  static encodeMed25519PublicKey(data) {
    return encodeCheck("med25519PublicKey", data);
  }
  /**
   * Decodes strkey med25519 public key to raw data.
   *
   * @param address - data to decode
   */
  static decodeMed25519PublicKey(address) {
    return decodeCheck("med25519PublicKey", address);
  }
  /**
   * Returns true if the given Stellar public key is a valid med25519 public key.
   *
   * @param publicKey - public key to check
   */
  static isValidMed25519PublicKey(publicKey) {
    return isValid("med25519PublicKey", publicKey);
  }
  /**
   * Encodes data to strkey preAuthTx.
   *
   * @param data - data to encode
   */
  static encodePreAuthTx(data) {
    return encodeCheck("preAuthTx", data);
  }
  /**
   * Decodes strkey PreAuthTx to raw data.
   *
   * @param address - data to decode
   */
  static decodePreAuthTx(address) {
    return decodeCheck("preAuthTx", address);
  }
  /**
   * Encodes data to strkey sha256 hash.
   *
   * @param data - data to encode
   */
  static encodeSha256Hash(data) {
    return encodeCheck("sha256Hash", data);
  }
  /**
   * Decodes strkey sha256 hash to raw data.
   *
   * @param address - data to decode
   */
  static decodeSha256Hash(address) {
    return decodeCheck("sha256Hash", address);
  }
  /**
   * Encodes raw data to strkey signed payload (P...).
   *
   * @param data - data to encode
   */
  static encodeSignedPayload(data) {
    return encodeCheck("signedPayload", data);
  }
  /**
   * Decodes strkey signed payload (P...) to raw data.
   *
   * @param address - address to decode
   */
  static decodeSignedPayload(address) {
    return decodeCheck("signedPayload", address);
  }
  /**
   * Checks validity of alleged signed payload (P...) strkey address.
   *
   * @param address - signer key to check
   */
  static isValidSignedPayload(address) {
    return isValid("signedPayload", address);
  }
  /**
   * Encodes raw data to strkey contract (C...).
   *
   * @param data - data to encode
   */
  static encodeContract(data) {
    return encodeCheck("contract", data);
  }
  /**
   * Decodes strkey contract (C...) to raw data.
   *
   * @param address - address to decode
   */
  static decodeContract(address) {
    return decodeCheck("contract", address);
  }
  /**
   * Checks validity of alleged contract (C...) strkey address.
   *
   * @param address - signer key to check
   */
  static isValidContract(address) {
    return isValid("contract", address);
  }
  /**
   * Encodes raw data to strkey claimable balance (B...).
   *
   * @param data - data to encode
   */
  static encodeClaimableBalance(data) {
    return encodeCheck("claimableBalance", data);
  }
  /**
   * Decodes strkey claimable balance (B...) to raw data.
   *
   * @param address - balance to decode
   */
  static decodeClaimableBalance(address) {
    return decodeCheck("claimableBalance", address);
  }
  /**
   * Checks validity of alleged claimable balance (B...) strkey address.
   *
   * @param address - balance to check
   */
  static isValidClaimableBalance(address) {
    return isValid("claimableBalance", address);
  }
  /**
   * Encodes raw data to strkey muxed contract (W...): the 32-byte contract ID
   * followed by the 8-byte big-endian mux ID.
   *
   * @param data - data to encode
   */
  static encodeMuxedContract(data) {
    return encodeCheck("muxedContract", data);
  }
  /**
   * Decodes strkey muxed contract (W...) to raw data.
   *
   * @param address - address to decode
   */
  static decodeMuxedContract(address) {
    return decodeCheck("muxedContract", address);
  }
  /**
   * Checks validity of alleged muxed contract (W...) strkey address.
   *
   * @param address - address to check
   */
  static isValidMuxedContract(address) {
    return isValid("muxedContract", address);
  }
  /**
   * Encodes raw data to strkey liquidity pool (L...).
   *
   * @param data - data to encode
   */
  static encodeLiquidityPool(data) {
    return encodeCheck("liquidityPool", data);
  }
  /**
   * Decodes strkey liquidity pool (L...) to raw data.
   *
   * @param address - address to decode
   */
  static decodeLiquidityPool(address) {
    return decodeCheck("liquidityPool", address);
  }
  /**
   * Checks validity of alleged liquidity pool (L...) strkey address.
   *
   * @param address - pool to check
   */
  static isValidLiquidityPool(address) {
    return isValid("liquidityPool", address);
  }
  /**
   * Returns the strkey type based on the prefix of the given strkey address,
   * or undefined if the prefix is invalid.
   *
   * @param address - the strkey address to check
   */
  static getVersionByteForPrefix(address) {
    if (address.length < 1) {
      return void 0;
    }
    const prefix = address[0];
    return strkeyTypes[prefix];
  }
};
function isValid(versionByteName, encoded) {
  if (typeof encoded !== "string") {
    return false;
  }
  if (!hasValidStrkeyFormat(versionByteName, encoded)) {
    return false;
  }
  if (strkeyTypes[encoded[0]] !== versionByteName) {
    return false;
  }
  let decoded;
  try {
    decoded = decodeCheck(versionByteName, encoded);
  } catch {
    return false;
  }
  switch (versionByteName) {
    case "ed25519PublicKey":
    // falls through
    case "ed25519SecretSeed":
    // falls through
    case "preAuthTx":
    // falls through
    case "sha256Hash":
    // falls through
    case "contract":
    case "liquidityPool":
      return decoded.length === 32;
    case "claimableBalance":
      return decoded.length === 32 + 1;
    // +1 byte for discriminant
    case "med25519PublicKey":
    case "muxedContract":
      return decoded.length === 40;
    // +8 bytes for the ID
    case "signedPayload":
      return true;
    default:
      return false;
  }
}
function decodeCheck(versionByteName, encoded) {
  if (typeof encoded !== "string") {
    throw new TypeError("encoded argument must be of type String");
  }
  if (!hasValidStrkeyFormat(versionByteName, encoded)) {
    throw strkeyFormatError(versionByteName, encoded);
  }
  const decoded = fromBase322(encoded, { padding: false });
  const versionByte = decoded[0];
  const payload = decoded.slice(0, -2);
  const data = payload.slice(1);
  const checksum = decoded.slice(-2);
  if (encoded !== toBase322(decoded)) {
    throw new Error("invalid encoded string");
  }
  const expectedVersion = versionBytes[versionByteName];
  if (versionByte !== expectedVersion) {
    throw new Error(
      `invalid version byte. expected ${expectedVersion}, got ${versionByte}`
    );
  }
  const expectedChecksum = calculateChecksum(payload);
  if (!verifyChecksum(expectedChecksum, checksum)) {
    throw new Error(`invalid checksum`);
  }
  if (versionByteName === "signedPayload") {
    assertSignedPayloadFraming(data);
  }
  if (versionByteName === "claimableBalance") {
    assertClaimableBalanceDiscriminant(data);
  }
  return data;
}
function encodeCheck(versionByteName, data) {
  if (data === null || data === void 0) {
    throw new Error("cannot encode null data");
  }
  if (!hasVersionByteName(versionByteName)) {
    throw new Error(
      `${versionByteName} is not a valid version byte name. Expected one of ${Object.keys(versionBytes).join(", ")}`
    );
  }
  const versionByte = versionBytes[versionByteName];
  const payload = concatUint8Arrays([Uint8Array.of(versionByte), data]);
  const unencoded = concatUint8Arrays([payload, calculateChecksum(payload)]);
  return toBase322(unencoded);
}
function calculateChecksum(payload) {
  const crcTable = [
    0,
    4129,
    8258,
    12387,
    16516,
    20645,
    24774,
    28903,
    33032,
    37161,
    41290,
    45419,
    49548,
    53677,
    57806,
    61935,
    4657,
    528,
    12915,
    8786,
    21173,
    17044,
    29431,
    25302,
    37689,
    33560,
    45947,
    41818,
    54205,
    50076,
    62463,
    58334,
    9314,
    13379,
    1056,
    5121,
    25830,
    29895,
    17572,
    21637,
    42346,
    46411,
    34088,
    38153,
    58862,
    62927,
    50604,
    54669,
    13907,
    9842,
    5649,
    1584,
    30423,
    26358,
    22165,
    18100,
    46939,
    42874,
    38681,
    34616,
    63455,
    59390,
    55197,
    51132,
    18628,
    22757,
    26758,
    30887,
    2112,
    6241,
    10242,
    14371,
    51660,
    55789,
    59790,
    63919,
    35144,
    39273,
    43274,
    47403,
    23285,
    19156,
    31415,
    27286,
    6769,
    2640,
    14899,
    10770,
    56317,
    52188,
    64447,
    60318,
    39801,
    35672,
    47931,
    43802,
    27814,
    31879,
    19684,
    23749,
    11298,
    15363,
    3168,
    7233,
    60846,
    64911,
    52716,
    56781,
    44330,
    48395,
    36200,
    40265,
    32407,
    28342,
    24277,
    20212,
    15891,
    11826,
    7761,
    3696,
    65439,
    61374,
    57309,
    53244,
    48923,
    44858,
    40793,
    36728,
    37256,
    33193,
    45514,
    41451,
    53516,
    49453,
    61774,
    57711,
    4224,
    161,
    12482,
    8419,
    20484,
    16421,
    28742,
    24679,
    33721,
    37784,
    41979,
    46042,
    49981,
    54044,
    58239,
    62302,
    689,
    4752,
    8947,
    13010,
    16949,
    21012,
    25207,
    29270,
    46570,
    42443,
    38312,
    34185,
    62830,
    58703,
    54572,
    50445,
    13538,
    9411,
    5280,
    1153,
    29798,
    25671,
    21540,
    17413,
    42971,
    47098,
    34713,
    38840,
    59231,
    63358,
    50973,
    55100,
    9939,
    14066,
    1681,
    5808,
    26199,
    30326,
    17941,
    22068,
    55628,
    51565,
    63758,
    59695,
    39368,
    35305,
    47498,
    43435,
    22596,
    18533,
    30726,
    26663,
    6336,
    2273,
    14466,
    10403,
    52093,
    56156,
    60223,
    64286,
    35833,
    39896,
    43963,
    48026,
    19061,
    23124,
    27191,
    31254,
    2801,
    6864,
    10931,
    14994,
    64814,
    60687,
    56684,
    52557,
    48554,
    44427,
    40424,
    36297,
    31782,
    27655,
    23652,
    19525,
    15522,
    11395,
    7392,
    3265,
    61215,
    65342,
    53085,
    57212,
    44955,
    49082,
    36825,
    40952,
    28183,
    32310,
    20053,
    24180,
    11923,
    16050,
    3793,
    7920
  ];
  let crc16 = 0;
  for (let i = 0; i < payload.length; i += 1) {
    const byte = payload[i];
    if (byte === void 0) {
      continue;
    }
    const lookupIndex = crc16 >> 8 ^ byte;
    crc16 = crc16 << 8 ^ (crcTable[lookupIndex] ?? 0);
    crc16 &= 65535;
  }
  const checksum = new Uint8Array(2);
  checksum[0] = crc16 & 255;
  checksum[1] = crc16 >> 8 & 255;
  return checksum;
}
function packMuxedContract(contractId, id) {
  assertBigIntFits(id, false, 64, "MuxedContract.id");
  const raw = new Uint8Array(40);
  raw.set(contractId, 0);
  new DataView(raw.buffer).setBigUint64(32, id);
  return raw;
}
function unpackMuxedContract(raw) {
  return {
    contractId: raw.subarray(0, 32),
    id: new DataView(raw.buffer, raw.byteOffset, raw.byteLength).getBigUint64(
      32
    )
  };
}

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/values/to-json.js
var OVERRIDES = /* @__PURE__ */ new Map();
function walkToJson(wire, schema) {
  const override = schema.name ? OVERRIDES.get(schema.name) : void 0;
  if (override) return override.toJson(wire);
  const s = schema;
  switch (s.kind) {
    case "bool":
      return wire;
    case "void":
      return null;
    case "int32":
    case "uint32":
      return wire;
    case "float":
    case "double":
      return wire;
    case "int64":
    case "uint64":
      return wire.toString();
    case "string":
      return wire.toJson();
    case "opaque":
    case "varOpaque":
      return uint8ArrayToHex(wire);
    case "enum": {
      const e = s;
      const name = e.nameByValue.get(wire);
      if (name === void 0) {
        throw new XdrError(
          `${schema.name ?? "enum"}: unknown enum value ${String(wire)}`
        );
      }
      return enumJsonNames(e.memberPrefix, e.nameByValue).bySource.get(name) ?? name;
    }
    case "option":
      return wire === null ? null : walkToJson(wire, s.element);
    case "array":
    case "fixedArray":
      return wire.map((v) => walkToJson(v, s.element));
    case "struct": {
      const rec = wire;
      const out = {};
      for (const [k, fieldSchema] of s.entries) {
        out[structFieldJsonName(k)] = walkToJson(rec[k], fieldSchema);
      }
      return out;
    }
    case "union": {
      const rec = wire;
      const disc = rec[s.switchKey];
      const matched = s.cases.find((c) => c.discriminant === disc);
      if (matched === void 0) {
        if (s.defaultArm !== void 0) {
          throw new XdrError(
            `${schema.name ?? "union"}: default arms are not supported in JSON`
          );
        }
        throw new XdrError(
          `${schema.name ?? "union"}: no case for discriminator ${String(disc)}`
        );
      }
      const arm = matched.arm;
      const names = unionCaseNames(s);
      const jsonKey = names.bySource.get(matched.name) ?? matched.name;
      if (isFieldArm2(arm)) {
        return {
          [jsonKey]: walkToJson(rec[arm.name], arm.schema)
        };
      }
      return jsonKey;
    }
    case "lazy":
      return walkToJson(wire, s.getSchema());
    default:
      throw new XdrError(
        `${schema.name ?? schema.kind}: toJson unsupported for kind ${schema.kind}`
      );
  }
}
function walkFromJson(json, schema) {
  const override = schema.name ? OVERRIDES.get(schema.name) : void 0;
  if (override) return override.fromJson(json);
  const s = schema;
  switch (s.kind) {
    case "bool":
      assertJsonType(json, "boolean", schema);
      return json;
    case "void":
      return void 0;
    case "int32":
    case "uint32": {
      assertJsonType(json, "number", schema);
      const value = json;
      const signed = s.kind === "int32";
      const min = signed ? -2147483648 : 0;
      const max = signed ? 2 ** 31 - 1 : 2 ** 32 - 1;
      if (!Number.isInteger(value) || value < min || value > max) {
        throw new XdrError(
          `${schema.name ?? s.kind}: value ${value} is not a valid ${s.kind}`
        );
      }
      return value;
    }
    case "float":
    case "double":
      assertJsonType(json, "number", schema);
      return json;
    case "int64":
    case "uint64": {
      assertJsonType(json, "string", schema);
      assertDecimalDigitBudget(json, 64, schema.name ?? s.kind);
      assertDecimalString(json, schema.name ?? s.kind);
      let value;
      try {
        value = BigInt(json);
      } catch {
        throw new XdrError(
          `${schema.name ?? s.kind}: "${json}" is not a valid ${s.kind}`
        );
      }
      assertBigIntFits(value, s.kind === "int64", 64, schema.name ?? s.kind);
      return value;
    }
    case "string": {
      assertJsonType(json, "string", schema);
      const str = XdrString.fromJson(json);
      if (str.length > s.maxLength) {
        throw new XdrError(
          `${schema.name ?? "string"}: length ${str.length} exceeds max ${s.maxLength}`
        );
      }
      return str;
    }
    case "opaque":
    case "varOpaque": {
      assertJsonType(json, "string", schema);
      let bytes;
      try {
        bytes = hexToUint8Array(json);
      } catch {
        throw new XdrError(`${schema.name ?? s.kind}: expected a hex string`);
      }
      if (s.kind === "opaque" && bytes.length !== s.length) {
        throw new XdrError(
          `${schema.name ?? "opaque"}: expected ${s.length} byte(s), got ${bytes.length}`
        );
      }
      if (s.kind === "varOpaque" && bytes.length > s.maxLength) {
        throw new XdrError(
          `${schema.name ?? "varOpaque"}: length ${bytes.length} exceeds max ${s.maxLength}`
        );
      }
      return bytes;
    }
    case "enum": {
      const e = s;
      assertJsonType(json, "string", schema);
      const target = json;
      const names = enumJsonNames(e.memberPrefix, e.nameByValue);
      const sourceName = names.byJson.get(target);
      if (sourceName !== void 0) {
        for (const [value, name] of e.nameByValue) {
          if (name === sourceName) return value;
        }
      }
      throw new XdrError(
        `${schema.name ?? "enum"}: unknown enum name ${target}`
      );
    }
    case "option":
      return json === null ? null : walkFromJson(json, s.element);
    case "array": {
      if (!Array.isArray(json)) {
        throw new XdrError(
          `${schema.name ?? "array"}: expected JSON array, got ${typeof json}`
        );
      }
      if (json.length > s.maxLength) {
        throw new XdrError(
          `${schema.name ?? "array"}: length ${json.length} exceeds max ${s.maxLength}`
        );
      }
      return json.map((v) => walkFromJson(v, s.element));
    }
    case "fixedArray": {
      if (!Array.isArray(json)) {
        throw new XdrError(
          `${schema.name ?? "fixedArray"}: expected JSON array, got ${typeof json}`
        );
      }
      if (json.length !== s.length) {
        throw new XdrError(
          `${schema.name ?? "fixedArray"}: expected length ${s.length}, got ${json.length}`
        );
      }
      return json.map((v) => walkFromJson(v, s.element));
    }
    case "struct": {
      if (!isPlainObject2(json)) {
        throw new XdrError(`${schema.name ?? "struct"}: expected JSON object`);
      }
      const rec = json;
      const out = {};
      const accepted = acceptedStructJsonKeys(s.entries);
      for (const key of Object.keys(rec)) {
        if (!accepted.has(key)) {
          throw new XdrError(
            `${schema.name ?? "struct"}: unknown field ${key}`
          );
        }
      }
      for (const [k, fieldSchema] of s.entries) {
        const snake = structFieldJsonName(k);
        const legacy = legacyStructFieldJsonName(k);
        if (legacy !== void 0 && Object.hasOwn(rec, snake) && Object.hasOwn(rec, legacy)) {
          throw new XdrError(
            `${schema.name ?? "struct"}: field ${k} given as both ${snake} and ${legacy}`
          );
        }
        const lookupKey = Object.hasOwn(rec, snake) ? snake : legacy !== void 0 && Object.hasOwn(rec, legacy) ? legacy : void 0;
        if (lookupKey === void 0) {
          if (unwrapLazy(fieldSchema).kind === "option") {
            out[k] = null;
            continue;
          }
          throw new XdrError(
            `${schema.name ?? "struct"}: missing field ${snake}`
          );
        }
        out[k] = walkFromJson(rec[lookupKey], fieldSchema);
      }
      return out;
    }
    case "union":
      return unionFromJson(json, s);
    case "lazy":
      return walkFromJson(json, s.getSchema());
    default:
      throw new XdrError(
        `${schema.name ?? schema.kind}: fromJson unsupported for kind ${schema.kind}`
      );
  }
}
function unionFromJson(json, schema) {
  let jsonKey;
  let payload;
  if (typeof json === "string") {
    jsonKey = json;
  } else if (isPlainObject2(json)) {
    const keys = Object.keys(json);
    if (keys.length !== 1) {
      throw new XdrError(
        `${schema.name ?? "union"}: expected single-key object, got ${keys.length}`
      );
    }
    jsonKey = keys[0];
    payload = json[jsonKey];
  } else {
    throw new XdrError(
      `${schema.name ?? "union"}: expected string or single-key object`
    );
  }
  const names = unionCaseNames(schema);
  const sourceName = names.byJson.get(jsonKey);
  const matched = sourceName === void 0 ? void 0 : schema.cases.find((c) => c.name === sourceName);
  if (matched === void 0) {
    if (schema.defaultArm !== void 0) {
      throw new XdrError(
        `${schema.name ?? "union"}: default arms are not supported in JSON`
      );
    }
    throw new XdrError(`${schema.name ?? "union"}: unknown case ${jsonKey}`);
  }
  const arm = matched.arm;
  const discriminant = matched.discriminant;
  const out = { [schema.switchKey]: discriminant };
  if (isFieldArm2(arm)) {
    if (payload === void 0) {
      throw new XdrError(
        `${schema.name ?? "union"}.${jsonKey}: missing arm payload`
      );
    }
    out[arm.name] = walkFromJson(payload, arm.schema);
  } else if (payload !== void 0 && payload !== null) {
    throw new XdrError(
      `${schema.name ?? "union"}.${jsonKey}: unexpected payload for void arm`
    );
  }
  return out;
}
function isFieldArm2(arm) {
  return typeof arm === "object" && arm !== null && "schema" in arm;
}
function unwrapLazy(schema) {
  let s = schema;
  while (s.kind === "lazy") {
    s = s.getSchema();
  }
  return s;
}
function assertJsonType(json, expected, schema) {
  if (typeof json !== expected) {
    throw new XdrError(
      `${schema.name ?? schema.kind}: expected JSON ${expected}, got ${typeof json}`
    );
  }
}
function isPlainObject2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Uint8Array);
}
function asDataView(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
function med25519ToStrkey(w) {
  assertBigIntFits(w.id, false, 64, "MuxedEd25519Account.id");
  const payload = new Uint8Array(40);
  payload.set(w.ed25519, 0);
  asDataView(payload).setBigUint64(32, w.id);
  return StrKey.encodeMed25519PublicKey(payload);
}
function med25519FromStrkey(json) {
  const raw = StrKey.decodeMed25519PublicKey(json);
  return {
    id: asDataView(raw).getBigUint64(32),
    ed25519: raw.subarray(0, 32)
  };
}
function muxedContractToStrkey(w) {
  return StrKey.encodeMuxedContract(packMuxedContract(w.contractId, w.id));
}
function muxedContractFromStrkey(json) {
  return unpackMuxedContract(StrKey.decodeMuxedContract(json));
}
function signedPayloadToStrkey(w) {
  const buf = new Uint8Array(32 + 4 + roundUp4(w.payload.length));
  buf.set(w.ed25519, 0);
  asDataView(buf).setUint32(32, w.payload.length);
  buf.set(w.payload, 36);
  return StrKey.encodeSignedPayload(buf);
}
function signedPayloadFromStrkey(json) {
  const raw = StrKey.decodeSignedPayload(json);
  return {
    ed25519: raw.subarray(0, 32),
    payload: raw.subarray(36, 36 + asDataView(raw).getUint32(32))
  };
}
OVERRIDES.set("PublicKey", {
  toJson(wire) {
    const w = wire;
    if (w.type !== 0) {
      throw new XdrError(
        `PublicKey: unsupported variant ${w.type} for JSON output`
      );
    }
    return StrKey.encodeEd25519PublicKey(w.ed25519);
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("PublicKey: expected G-strkey string");
    }
    return {
      type: 0,
      ed25519: StrKey.decodeEd25519PublicKey(json)
    };
  }
});
OVERRIDES.set("MuxedAccount", {
  toJson(wire) {
    const w = wire;
    if (w.type === 0) {
      return StrKey.encodeEd25519PublicKey(w.ed25519);
    }
    return med25519ToStrkey(w.med25519);
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("MuxedAccount: expected strkey string");
    }
    if (json.startsWith("G")) {
      return {
        type: 0,
        ed25519: StrKey.decodeEd25519PublicKey(json)
      };
    }
    if (json.startsWith("M")) {
      return { type: 256, med25519: med25519FromStrkey(json) };
    }
    throw new XdrError(`MuxedAccount: unsupported strkey prefix in ${json}`);
  }
});
var MED25519_OVERRIDE = {
  toJson(wire) {
    return med25519ToStrkey(wire);
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("med25519 account: expected M-strkey string");
    }
    return med25519FromStrkey(json);
  }
};
OVERRIDES.set("MuxedEd25519Account", MED25519_OVERRIDE);
OVERRIDES.set("MuxedAccountMed25519", MED25519_OVERRIDE);
OVERRIDES.set("MuxedContract", {
  toJson(wire) {
    return muxedContractToStrkey(wire);
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("MuxedContract: expected W-strkey string");
    }
    return muxedContractFromStrkey(json);
  }
});
OVERRIDES.set("SignerKey", {
  toJson(wire) {
    const w = wire;
    switch (w.type) {
      case 0:
        return StrKey.encodeEd25519PublicKey(w.ed25519);
      case 1:
        return StrKey.encodePreAuthTx(w.preAuthTx);
      case 2:
        return StrKey.encodeSha256Hash(w.hashX);
      case 3:
        return signedPayloadToStrkey(w.ed25519SignedPayload);
    }
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("SignerKey: expected strkey string");
    }
    if (json.startsWith("G")) {
      return {
        type: 0,
        ed25519: StrKey.decodeEd25519PublicKey(json)
      };
    }
    if (json.startsWith("T")) {
      return {
        type: 1,
        preAuthTx: StrKey.decodePreAuthTx(json)
      };
    }
    if (json.startsWith("X")) {
      return { type: 2, hashX: StrKey.decodeSha256Hash(json) };
    }
    if (json.startsWith("P")) {
      return { type: 3, ed25519SignedPayload: signedPayloadFromStrkey(json) };
    }
    throw new XdrError(`SignerKey: unsupported strkey prefix in ${json}`);
  }
});
OVERRIDES.set("SignerKeyEd25519SignedPayload", {
  toJson(wire) {
    return signedPayloadToStrkey(wire);
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError(
        "SignerKeyEd25519SignedPayload: expected P-strkey string"
      );
    }
    return signedPayloadFromStrkey(json);
  }
});
OVERRIDES.set("ScAddress", {
  toJson(wire) {
    const w = wire;
    switch (w.type) {
      case 0:
        return StrKey.encodeEd25519PublicKey(w.accountId.ed25519);
      case 1:
        return StrKey.encodeContract(w.contractId);
      case 2:
        return med25519ToStrkey(w.muxedAccount);
      case 3: {
        const cb = w.claimableBalanceId;
        const raw = new Uint8Array(1 + 32);
        raw.set(cb.v0, 1);
        return StrKey.encodeClaimableBalance(raw);
      }
      case 4:
        return StrKey.encodeLiquidityPool(w.liquidityPoolId);
      case 5:
        return muxedContractToStrkey(w.muxedContract);
      default: {
        const unknown = w;
        throw new XdrError(
          `ScAddress: unsupported type ${unknown.type}`
        );
      }
    }
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("ScAddress: expected strkey string");
    }
    if (json.startsWith("G")) {
      return {
        type: 0,
        accountId: {
          type: 0,
          ed25519: StrKey.decodeEd25519PublicKey(json)
        }
      };
    }
    if (json.startsWith("C")) {
      return { type: 1, contractId: StrKey.decodeContract(json) };
    }
    if (json.startsWith("M")) {
      return { type: 2, muxedAccount: med25519FromStrkey(json) };
    }
    if (json.startsWith("B")) {
      const raw = StrKey.decodeClaimableBalance(json);
      return {
        type: 3,
        claimableBalanceId: {
          type: raw[0],
          v0: raw.subarray(1)
        }
      };
    }
    if (json.startsWith("L")) {
      return {
        type: 4,
        liquidityPoolId: StrKey.decodeLiquidityPool(json)
      };
    }
    if (json.startsWith("W")) {
      return { type: 5, muxedContract: muxedContractFromStrkey(json) };
    }
    throw new XdrError(`ScAddress: unsupported strkey prefix in ${json}`);
  }
});
OVERRIDES.set("ClaimableBalanceId", {
  toJson(wire) {
    const w = wire;
    const raw = new Uint8Array(1 + 32);
    raw.set(w.v0, 1);
    return StrKey.encodeClaimableBalance(raw);
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("ClaimableBalanceId: expected B-strkey string");
    }
    const raw = StrKey.decodeClaimableBalance(json);
    return { type: raw[0], v0: raw.subarray(1) };
  }
});
OVERRIDES.set("PoolId", {
  toJson(wire) {
    return StrKey.encodeLiquidityPool(wire);
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("PoolId: expected L-strkey string");
    }
    return StrKey.decodeLiquidityPool(json);
  }
});
OVERRIDES.set("ContractId", {
  toJson(wire) {
    return StrKey.encodeContract(wire);
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("ContractId: expected C-strkey string");
    }
    return StrKey.decodeContract(json);
  }
});
OVERRIDES.set("AssetCode4", {
  toJson(wire) {
    return new XdrString(trimTrailingZeros(wire, 0)).toJson();
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("AssetCode4: expected escaped-string JSON");
    }
    return padRightZeros(XdrString.fromJson(json).bytes, 4);
  }
});
OVERRIDES.set("AssetCode12", {
  toJson(wire) {
    return new XdrString(trimTrailingZeros(wire, 5)).toJson();
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("AssetCode12: expected escaped-string JSON");
    }
    const bytes = XdrString.fromJson(json).bytes;
    if (bytes.length < 5) {
      throw new XdrError(
        "AssetCode12: code must be at least 5 bytes; use AssetCode4 for shorter codes"
      );
    }
    return padRightZeros(bytes, 12);
  }
});
OVERRIDES.set("AssetCode", {
  toJson(wire) {
    const w = wire;
    return w.assetCode4 !== void 0 ? new XdrString(trimTrailingZeros(w.assetCode4, 0)).toJson() : new XdrString(
      trimTrailingZeros(w.assetCode12, 5)
    ).toJson();
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("AssetCode: expected escaped-string JSON");
    }
    const bytes = XdrString.fromJson(json).bytes;
    return bytes.length <= 4 ? { type: 1, assetCode4: padRightZeros(bytes, 4) } : { type: 2, assetCode12: padRightZeros(bytes, 12) };
  }
});
function trimTrailingZeros(bytes, minLen) {
  let end = bytes.length;
  while (end > minLen && bytes[end - 1] === 0) end -= 1;
  return end === bytes.length ? bytes : bytes.slice(0, end);
}
function padRightZeros(bytes, length) {
  if (bytes.length >= length) return bytes;
  const out = new Uint8Array(length);
  out.set(bytes);
  return out;
}
OVERRIDES.set("Int128Parts", {
  toJson(wire) {
    return partsTo128BigInt(wire, true).toString();
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("Int128Parts: expected decimal string");
    }
    assertDecimalDigitBudget(json, 128, "Int128Parts");
    assertDecimalString(json, "Int128Parts");
    const value = BigInt(json);
    assertBigIntFits(value, true, 128, "Int128Parts");
    return bigIntTo128Parts(value, true);
  }
});
OVERRIDES.set("Uint128Parts", {
  toJson(wire) {
    return partsTo128BigInt(wire, false).toString();
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("Uint128Parts: expected decimal string");
    }
    assertDecimalDigitBudget(json, 128, "Uint128Parts");
    assertDecimalString(json, "Uint128Parts");
    const value = BigInt(json);
    assertBigIntFits(value, false, 128, "Uint128Parts");
    return bigIntTo128Parts(value, false);
  }
});
OVERRIDES.set("Int256Parts", {
  toJson(wire) {
    return partsTo256BigInt(wire, true).toString();
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("Int256Parts: expected decimal string");
    }
    assertDecimalDigitBudget(json, 256, "Int256Parts");
    assertDecimalString(json, "Int256Parts");
    const value = BigInt(json);
    assertBigIntFits(value, true, 256, "Int256Parts");
    return bigIntTo256Parts(value, true);
  }
});
OVERRIDES.set("Uint256Parts", {
  toJson(wire) {
    return partsTo256BigInt(wire, false).toString();
  },
  fromJson(json) {
    if (typeof json !== "string") {
      throw new XdrError("Uint256Parts: expected decimal string");
    }
    assertDecimalDigitBudget(json, 256, "Uint256Parts");
    assertDecimalString(json, "Uint256Parts");
    const value = BigInt(json);
    assertBigIntFits(value, false, 256, "Uint256Parts");
    return bigIntTo256Parts(value, false);
  }
});
function roundUp4(n) {
  return n + (4 - n % 4) % 4;
}

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/values/xdr-value.js
var MAX_XDR_DEPTH = 1550;
var DEPTH_OPTIONS = { maxDepth: MAX_XDR_DEPTH };
var XdrValue = class _XdrValue {
  toXdr(format = "raw") {
    const ctor = this.constructor;
    if (!ctor.schema) {
      throw new XdrError(`${ctor.name}: missing static schema`);
    }
    const bytes = ctor.schema.encode(this.toXdrObject(), DEPTH_OPTIONS);
    return encodeBytes(bytes, format);
  }
  toXDR(format = "raw") {
    return encodeBytes(this.toXdr(), format);
  }
  toString() {
    return uint8ArrayToBase64(this.toXdr());
  }
  toJson() {
    const ctor = this.constructor;
    if (!ctor.schema) {
      throw new XdrError(`${ctor.name}: missing static schema`);
    }
    return walkToJson(this.toXdrObject(), ctor.schema);
  }
  /**
   * JavaScript-standard `JSON.stringify` hook — delegates to {@link toJson};
   * call that instead. Without this hook, stringify would throw on bigint
   * fields (`int64`/`uint64`) and dump raw byte internals. To substitute a
   * custom encoding, pass a replacer to `JSON.stringify` (its `this[key]` is
   * the original instance).
   */
  toJSON() {
    return this.toJson();
  }
  // Widened to `XdrValue` (not `this`): polymorphic `this` in parameter
  // position intersects a union's arms to `never`, making equals uncallable
  // on union-typed values (ScVal, Memo, ...). Cross-type calls return false.
  equals(other) {
    if (this === other) return true;
    if (other == null || !(other instanceof _XdrValue)) return false;
    if (this.constructor !== other.constructor) return false;
    return areUint8ArraysEqual(this.toXdr(), other.toXdr());
  }
  static fromXdr(input, format) {
    assertXdrType(this, "fromXdr", true);
    const bytes = decodeBytes(input, format);
    return this.fromXdrObject(this.schema.decode(bytes, DEPTH_OPTIONS));
  }
  /**
   * @deprecated Use {@link XdrValue.fromXdr} instead.
   * Deprecated in version v17.0.0
   */
  static fromXDR(input, format) {
    const bytes = decodeBytes(input, format);
    return this.fromXdrObject(this.schema.decode(bytes, DEPTH_OPTIONS));
  }
  static validateXdr(input, format) {
    assertXdrType(this, "validateXdr");
    let bytes;
    try {
      bytes = decodeBytes(input, format);
    } catch {
      return false;
    }
    return this.schema.validateXdr(bytes, DEPTH_OPTIONS);
  }
  /**
   * @deprecated Use {@link XdrValue.validateXdr} instead.
   * Deprecated in version v17.0.0
   */
  static validateXDR(input, format) {
    let bytes;
    try {
      bytes = decodeBytes(input, format);
    } catch {
      return false;
    }
    return this.schema.validateXdr(bytes, DEPTH_OPTIONS);
  }
  static fromJson(json) {
    assertXdrType(this, "fromJson", true);
    return this.fromXdrObject(walkFromJson(json, this.schema));
  }
};
function describeType(type) {
  if (typeof type === "function") {
    return type.name || "an anonymous function or class";
  }
  if (type === null || type === void 0) return String(type);
  if (typeof type === "object") {
    return `an instance of ${type.constructor?.name || "an anonymous object"}`;
  }
  return typeof type === "string" ? `the string "${type}"` : `the ${typeof type} ${String(type)}`;
}
function assertXdrType(type, fn, needsFromXdrObject = false) {
  if (!type?.schema) {
    throw new TypeError(
      `${fn}: ${describeType(type)} has no static schema, so it is not a usable XDR type. Pass a generated class such as xdr.ScVal, or declare \`static readonly schema\` on a class of your own.`
    );
  }
  if (needsFromXdrObject && typeof type.fromXdrObject !== "function") {
    throw new TypeError(
      `${fn}: ${describeType(type)} has a static schema but no static fromXdrObject, so it can encode but not decode. Declare \`static fromXdrObject(wire)\` on it.`
    );
  }
}
function encodeBytes(bytes, format) {
  switch (format) {
    case "raw":
      return bytes;
    case "hex":
      return uint8ArrayToHex(bytes);
    case "base64":
      return uint8ArrayToBase64(bytes);
    default:
      throw new XdrError(`toXdr: unknown format "${String(format)}"`);
  }
}
function decodeBytes(input, format) {
  if (input instanceof Uint8Array) return input;
  if (typeof input !== "string") {
    throw new TypeError(
      `fromXdr: expected a string or Uint8Array, got ${typeof input}`
    );
  }
  if (format === void 0 || format === "raw") {
    throw new XdrError(
      "fromXdr: string input requires format ('hex' | 'base64')"
    );
  }
  if (format === "hex" || format === "base64") {
    try {
      return format === "hex" ? hexToUint8Array(input) : base64ToUint8Array(input);
    } catch {
      throw new XdrError(`invalid ${format} input`);
    }
  }
  throw new XdrError(`fromXdr: unknown format "${String(format)}"`);
}

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/values/bytes-value.js
function decodeBytesInput(input, encoding) {
  if (input instanceof Uint8Array) return input;
  if (encoding === "ascii") return stringToUint8Array(input);
  return decodeBytes(input, encoding);
}
function encodeBytesOutput(bytes, encoding) {
  if (encoding === "ascii") return uint8ArrayToString(bytes);
  return encodeBytes(bytes, encoding);
}
var BytesValue = class extends XdrValue {
  value;
  constructor(value) {
    super();
    const ctor = this.constructor;
    let bytes = decodeBytesInput(value, ctor.encoding);
    if (typeof value === "string" && ctor.padTo !== void 0 && bytes.length < ctor.padTo) {
      const padded = new Uint8Array(ctor.padTo);
      padded.set(bytes);
      bytes = padded;
    }
    if (ctor.byteLength !== void 0 && bytes.length !== ctor.byteLength) {
      throw new XdrError(
        `${ctor.name}: expected ${ctor.byteLength} byte(s), got ${bytes.length}`
      );
    }
    this.value = bytes;
  }
  /**
   * Render the bytes in the class's declared `encoding`.
   *
   * For the XDR wire form regardless of the declared encoding, use
   * {@link XdrValue.toXdr | `toXdr("base64")`}.
   */
  toString() {
    const ctor = this.constructor;
    return encodeBytesOutput(this.value, ctor.encoding);
  }
  toXdrObject() {
    return this.value;
  }
  // `toJson()` is inherited from `XdrValue` — the JSON walker dispatches
  // on schema name. With named-schema codegen for typedef-opaque aliases
  // (Hash, AssetCode4, PoolId, ContractId, …), the walker fires the
  // appropriate override; without one, falls through to the kind-based
  // default (`opaque`/`varOpaque` → hex per SEP-0051).
  toBytes() {
    return this.value;
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/values/enum-value.js
var EnumValue = class extends XdrValue {
  name;
  value;
  constructor(name, value) {
    super();
    this.name = name;
    this.value = value;
  }
  toXdrObject() {
    return this.value;
  }
};
function withMemberPrefix(schema, memberPrefix) {
  return Object.assign(schema, { memberPrefix });
}
function enumFromValue(className, schema, instances, value) {
  const name = schema.nameByValue.get(value);
  if (name === void 0) {
    throw new XdrError(`${className}: unknown enum value ${value}`);
  }
  return enumFromName(className, instances, name);
}
function enumFromName(className, instances, name) {
  const instance = instances[name];
  if (!(instance instanceof EnumValue)) {
    throw new XdrError(`${className}: unknown name ${name}`);
  }
  return instance;
}

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/public-key-type.js
var PublicKeyType = class _PublicKeyType extends EnumValue {
  static publicKeyTypeEd25519 = new _PublicKeyType(
    "publicKeyTypeEd25519",
    0
  );
  static schema = enumType("PublicKeyType", {
    publicKeyTypeEd25519: 0
  });
  static fromValue(value) {
    return enumFromValue(
      "PublicKeyType",
      _PublicKeyType.schema,
      _PublicKeyType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("PublicKeyType", _PublicKeyType, name);
  }
  static fromXdrObject(wire) {
    return _PublicKeyType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/uint256-bytes.js
var Uint256Bytes = class _Uint256Bytes extends BytesValue {
  static byteLength = 32;
  static encoding = "hex";
  static schema = opaque(32, "Uint256Bytes");
  static fromXdrObject(wire) {
    return new _Uint256Bytes(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/public-key.js
var PublicKeyBase = class _PublicKeyBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _PublicKeyBase) {
      throw new TypeError(
        "new xdr.PublicKey(...) is not supported: XDR unions are built from per-variant factories. Call xdr.PublicKey.publicKeyTypeEd25519(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union("PublicKey", {
    switchOn: PublicKeyType.schema,
    cases: [
      case_("publicKeyTypeEd25519", 0, field("ed25519", Uint256Bytes.schema))
    ]
  });
  static publicKeyTypeEd25519(ed25519) {
    return new PublicKeyEd25519(ed25519);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new PublicKeyEd25519(Uint256Bytes.fromXdrObject(wire.ed25519));
    }
    throw new XdrError(
      `PublicKey: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete PublicKey variant.
   * Use this instead of `instanceof PublicKey`: the exported `PublicKey` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `PublicKey.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _PublicKeyBase;
  }
};
var PublicKeyEd25519 = class extends PublicKeyBase {
  type = "publicKeyTypeEd25519";
  ed25519;
  constructor(ed25519) {
    super();
    this.ed25519 = ed25519 instanceof Uint256Bytes ? ed25519 : new Uint256Bytes(ed25519);
  }
  get value() {
    return this.ed25519;
  }
  toXdrObject() {
    return { type: 0, ed25519: this.ed25519.toXdrObject() };
  }
};
var PublicKey = PublicKeyBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/signer-key-type.js
var SignerKeyType = class _SignerKeyType extends EnumValue {
  static signerKeyTypeEd25519 = new _SignerKeyType(
    "signerKeyTypeEd25519",
    0
  );
  static signerKeyTypePreAuthTx = new _SignerKeyType(
    "signerKeyTypePreAuthTx",
    1
  );
  static signerKeyTypeHashX = new _SignerKeyType(
    "signerKeyTypeHashX",
    2
  );
  static signerKeyTypeEd25519SignedPayload = new _SignerKeyType(
    "signerKeyTypeEd25519SignedPayload",
    3
  );
  static schema = withMemberPrefix(
    enumType("SignerKeyType", {
      signerKeyTypeEd25519: 0,
      signerKeyTypePreAuthTx: 1,
      signerKeyTypeHashX: 2,
      signerKeyTypeEd25519SignedPayload: 3
    }),
    "signerKeyType"
  );
  static fromValue(value) {
    return enumFromValue(
      "SignerKeyType",
      _SignerKeyType.schema,
      _SignerKeyType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("SignerKeyType", _SignerKeyType, name);
  }
  static fromXdrObject(wire) {
    return _SignerKeyType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/signer-key-ed25519-signed-payload.js
var SignerKeyEd25519SignedPayload = class _SignerKeyEd25519SignedPayload extends XdrValue {
  ed25519;
  payload;
  static schema = struct(
    "SignerKeyEd25519SignedPayload",
    {
      ed25519: Uint256Bytes.schema,
      payload: varOpaque(64)
    }
  );
  constructor(input) {
    super();
    this.ed25519 = input.ed25519 instanceof Uint256Bytes ? input.ed25519 : new Uint256Bytes(input.ed25519);
    this.payload = input.payload;
  }
  toXdrObject() {
    return {
      ed25519: this.ed25519.toXdrObject(),
      payload: this.payload
    };
  }
  static fromXdrObject(wire) {
    return new _SignerKeyEd25519SignedPayload({
      ed25519: Uint256Bytes.fromXdrObject(wire.ed25519),
      payload: wire.payload
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/signer-key.js
var SignerKeyBase = class _SignerKeyBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _SignerKeyBase) {
      throw new TypeError(
        "new xdr.SignerKey(...) is not supported: XDR unions are built from per-variant factories. Call xdr.SignerKey.signerKeyTypeEd25519(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union("SignerKey", {
    switchOn: SignerKeyType.schema,
    cases: [
      case_("signerKeyTypeEd25519", 0, field("ed25519", Uint256Bytes.schema)),
      case_(
        "signerKeyTypePreAuthTx",
        1,
        field("preAuthTx", Uint256Bytes.schema)
      ),
      case_("signerKeyTypeHashX", 2, field("hashX", Uint256Bytes.schema)),
      case_(
        "signerKeyTypeEd25519SignedPayload",
        3,
        field("ed25519SignedPayload", SignerKeyEd25519SignedPayload.schema)
      )
    ]
  });
  static signerKeyTypeEd25519(ed25519) {
    return new SignerKeyEd25519(ed25519);
  }
  static signerKeyTypePreAuthTx(preAuthTx) {
    return new SignerKeyPreAuthTx(preAuthTx);
  }
  static signerKeyTypeHashX(hashX) {
    return new SignerKeyHashX(hashX);
  }
  static signerKeyTypeEd25519SignedPayload(ed25519SignedPayload) {
    return new SignerKeyEd25519SignedPayloadArm(ed25519SignedPayload);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new SignerKeyEd25519(Uint256Bytes.fromXdrObject(wire.ed25519));
      case 1:
        return new SignerKeyPreAuthTx(
          Uint256Bytes.fromXdrObject(wire.preAuthTx)
        );
      case 2:
        return new SignerKeyHashX(Uint256Bytes.fromXdrObject(wire.hashX));
      case 3:
        return new SignerKeyEd25519SignedPayloadArm(
          SignerKeyEd25519SignedPayload.fromXdrObject(
            wire.ed25519SignedPayload
          )
        );
    }
    throw new XdrError(
      `SignerKey: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete SignerKey variant.
   * Use this instead of `instanceof SignerKey`: the exported `SignerKey` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `SignerKey.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _SignerKeyBase;
  }
};
var SignerKeyEd25519 = class extends SignerKeyBase {
  type = "signerKeyTypeEd25519";
  ed25519;
  constructor(ed25519) {
    super();
    this.ed25519 = ed25519 instanceof Uint256Bytes ? ed25519 : new Uint256Bytes(ed25519);
  }
  get value() {
    return this.ed25519;
  }
  toXdrObject() {
    return { type: 0, ed25519: this.ed25519.toXdrObject() };
  }
};
var SignerKeyPreAuthTx = class extends SignerKeyBase {
  type = "signerKeyTypePreAuthTx";
  preAuthTx;
  constructor(preAuthTx) {
    super();
    this.preAuthTx = preAuthTx instanceof Uint256Bytes ? preAuthTx : new Uint256Bytes(preAuthTx);
  }
  get value() {
    return this.preAuthTx;
  }
  toXdrObject() {
    return { type: 1, preAuthTx: this.preAuthTx.toXdrObject() };
  }
};
var SignerKeyHashX = class extends SignerKeyBase {
  type = "signerKeyTypeHashX";
  hashX;
  constructor(hashX) {
    super();
    this.hashX = hashX instanceof Uint256Bytes ? hashX : new Uint256Bytes(hashX);
  }
  get value() {
    return this.hashX;
  }
  toXdrObject() {
    return { type: 2, hashX: this.hashX.toXdrObject() };
  }
};
var SignerKeyEd25519SignedPayloadArm = class extends SignerKeyBase {
  type = "signerKeyTypeEd25519SignedPayload";
  ed25519SignedPayload;
  constructor(ed25519SignedPayload) {
    super();
    this.ed25519SignedPayload = ed25519SignedPayload;
  }
  get value() {
    return this.ed25519SignedPayload;
  }
  toXdrObject() {
    return {
      type: 3,
      ed25519SignedPayload: this.ed25519SignedPayload.toXdrObject()
    };
  }
};
var SignerKey$1 = SignerKeyBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/signer.js
var Signer = class _Signer extends XdrValue {
  key;
  weight;
  static schema = struct("Signer", {
    key: SignerKey$1.schema,
    weight: uint32()
  });
  constructor(input) {
    super();
    this.key = input.key;
    this.weight = input.weight;
  }
  toXdrObject() {
    return {
      key: this.key.toXdrObject(),
      weight: this.weight
    };
  }
  static fromXdrObject(wire) {
    return new _Signer({
      key: SignerKey$1.fromXdrObject(wire.key),
      weight: wire.weight
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/extension-point.js
var ExtensionPointBase = class _ExtensionPointBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _ExtensionPointBase) {
      throw new TypeError(
        "new xdr.ExtensionPoint(...) is not supported: XDR unions are built from per-variant factories. Call xdr.ExtensionPoint.v0() (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "ExtensionPoint",
    {
      switchOn: int32(),
      cases: [case_("v0", 0, void_())],
      switchKey: "v"
    }
  );
  static v0() {
    return new ExtensionPointV0();
  }
  static fromXdrObject(wire) {
    switch (wire.v) {
      case 0:
        return new ExtensionPointV0();
    }
    throw new XdrError(
      `ExtensionPoint: unknown v ${wire.v}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete ExtensionPoint variant.
   * Use this instead of `instanceof ExtensionPoint`: the exported `ExtensionPoint` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `ExtensionPoint.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _ExtensionPointBase;
  }
};
var ExtensionPointV0 = class extends ExtensionPointBase {
  type = "v0";
  get value() {
    return null;
  }
  toXdrObject() {
    return { v: 0 };
  }
};
var ExtensionPoint = ExtensionPointBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/asset-type.js
var AssetType = class _AssetType extends EnumValue {
  static assetTypeNative = new _AssetType("assetTypeNative", 0);
  static assetTypeCreditAlphanum4 = new _AssetType(
    "assetTypeCreditAlphanum4",
    1
  );
  static assetTypeCreditAlphanum12 = new _AssetType(
    "assetTypeCreditAlphanum12",
    2
  );
  static assetTypePoolShare = new _AssetType("assetTypePoolShare", 3);
  static schema = withMemberPrefix(
    enumType("AssetType", {
      assetTypeNative: 0,
      assetTypeCreditAlphanum4: 1,
      assetTypeCreditAlphanum12: 2,
      assetTypePoolShare: 3
    }),
    "assetType"
  );
  static fromValue(value) {
    return enumFromValue("AssetType", _AssetType.schema, _AssetType, value);
  }
  static fromName(name) {
    return enumFromName("AssetType", _AssetType, name);
  }
  static fromXdrObject(wire) {
    return _AssetType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/asset-code4.js
var AssetCode4 = class _AssetCode4 extends BytesValue {
  static byteLength = 4;
  static padTo = 4;
  static encoding = "ascii";
  static schema = opaque(4, "AssetCode4");
  static fromXdrObject(wire) {
    return new _AssetCode4(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/asset-code12.js
var AssetCode12 = class _AssetCode12 extends BytesValue {
  static byteLength = 12;
  static padTo = 12;
  static encoding = "ascii";
  static schema = opaque(12, "AssetCode12");
  static fromXdrObject(wire) {
    return new _AssetCode12(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/asset-code.js
var AssetCodeBase = class _AssetCodeBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _AssetCodeBase) {
      throw new TypeError(
        "new xdr.AssetCode(...) is not supported: XDR unions are built from per-variant factories. Call xdr.AssetCode.assetTypeCreditAlphanum4(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union("AssetCode", {
    switchOn: AssetType.schema,
    cases: [
      case_(
        "assetTypeCreditAlphanum4",
        1,
        field("assetCode4", AssetCode4.schema)
      ),
      case_(
        "assetTypeCreditAlphanum12",
        2,
        field("assetCode12", AssetCode12.schema)
      )
    ]
  });
  static assetTypeCreditAlphanum4(assetCode4) {
    return new AssetCodeCreditAlphanum4(assetCode4);
  }
  static assetTypeCreditAlphanum12(assetCode12) {
    return new AssetCodeCreditAlphanum12(assetCode12);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 1:
        return new AssetCodeCreditAlphanum4(
          AssetCode4.fromXdrObject(wire.assetCode4)
        );
      case 2:
        return new AssetCodeCreditAlphanum12(
          AssetCode12.fromXdrObject(wire.assetCode12)
        );
    }
    throw new XdrError(
      `AssetCode: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete AssetCode variant.
   * Use this instead of `instanceof AssetCode`: the exported `AssetCode` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `AssetCode.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _AssetCodeBase;
  }
};
var AssetCodeCreditAlphanum4 = class extends AssetCodeBase {
  type = "assetTypeCreditAlphanum4";
  assetCode4;
  constructor(assetCode4) {
    super();
    this.assetCode4 = assetCode4 instanceof AssetCode4 ? assetCode4 : new AssetCode4(assetCode4);
  }
  get value() {
    return this.assetCode4;
  }
  toXdrObject() {
    return { type: 1, assetCode4: this.assetCode4.toXdrObject() };
  }
};
var AssetCodeCreditAlphanum12 = class extends AssetCodeBase {
  type = "assetTypeCreditAlphanum12";
  assetCode12;
  constructor(assetCode12) {
    super();
    this.assetCode12 = assetCode12 instanceof AssetCode12 ? assetCode12 : new AssetCode12(assetCode12);
  }
  get value() {
    return this.assetCode12;
  }
  toXdrObject() {
    return { type: 2, assetCode12: this.assetCode12.toXdrObject() };
  }
};
var AssetCode = AssetCodeBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/allow-trust-op.js
var AllowTrustOp = class _AllowTrustOp extends XdrValue {
  trustor;
  asset;
  authorize;
  static schema = struct("AllowTrustOp", {
    trustor: PublicKey.schema,
    asset: AssetCode.schema,
    authorize: uint32()
  });
  constructor(input) {
    super();
    this.trustor = input.trustor;
    this.asset = input.asset;
    this.authorize = input.authorize;
  }
  toXdrObject() {
    return {
      trustor: this.trustor.toXdrObject(),
      asset: this.asset.toXdrObject(),
      authorize: this.authorize
    };
  }
  static fromXdrObject(wire) {
    return new _AllowTrustOp({
      trustor: PublicKey.fromXdrObject(wire.trustor),
      asset: AssetCode.fromXdrObject(wire.asset),
      authorize: wire.authorize
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/alpha-num12.js
var AlphaNum12 = class _AlphaNum12 extends XdrValue {
  assetCode;
  issuer;
  static schema = struct("AlphaNum12", {
    assetCode: AssetCode12.schema,
    issuer: PublicKey.schema
  });
  constructor(input) {
    super();
    this.assetCode = input.assetCode instanceof AssetCode12 ? input.assetCode : new AssetCode12(input.assetCode);
    this.issuer = input.issuer;
  }
  toXdrObject() {
    return {
      assetCode: this.assetCode.toXdrObject(),
      issuer: this.issuer.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _AlphaNum12({
      assetCode: AssetCode12.fromXdrObject(wire.assetCode),
      issuer: PublicKey.fromXdrObject(wire.issuer)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/alpha-num4.js
var AlphaNum4 = class _AlphaNum4 extends XdrValue {
  assetCode;
  issuer;
  static schema = struct("AlphaNum4", {
    assetCode: AssetCode4.schema,
    issuer: PublicKey.schema
  });
  constructor(input) {
    super();
    this.assetCode = input.assetCode instanceof AssetCode4 ? input.assetCode : new AssetCode4(input.assetCode);
    this.issuer = input.issuer;
  }
  toXdrObject() {
    return {
      assetCode: this.assetCode.toXdrObject(),
      issuer: this.issuer.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _AlphaNum4({
      assetCode: AssetCode4.fromXdrObject(wire.assetCode),
      issuer: PublicKey.fromXdrObject(wire.issuer)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/asset.js
var AssetBase = class _AssetBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _AssetBase) {
      throw new TypeError(
        "new xdr.Asset(...) is not supported: XDR unions are built from per-variant factories. Call xdr.Asset.assetTypeNative() (or another arm factory) instead."
      );
    }
  }
  static schema = union("Asset", {
    switchOn: AssetType.schema,
    cases: [
      case_("assetTypeNative", 0, void_()),
      case_(
        "assetTypeCreditAlphanum4",
        1,
        field("alphaNum4", AlphaNum4.schema)
      ),
      case_(
        "assetTypeCreditAlphanum12",
        2,
        field("alphaNum12", AlphaNum12.schema)
      )
    ]
  });
  static assetTypeNative() {
    return new AssetNative();
  }
  static assetTypeCreditAlphanum4(alphaNum4) {
    return new AssetCreditAlphanum4(alphaNum4);
  }
  static assetTypeCreditAlphanum12(alphaNum12) {
    return new AssetCreditAlphanum12(alphaNum12);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new AssetNative();
      case 1:
        return new AssetCreditAlphanum4(
          AlphaNum4.fromXdrObject(wire.alphaNum4)
        );
      case 2:
        return new AssetCreditAlphanum12(
          AlphaNum12.fromXdrObject(wire.alphaNum12)
        );
    }
    throw new XdrError(
      `Asset: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete Asset variant.
   * Use this instead of `instanceof Asset`: the exported `Asset` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `Asset.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _AssetBase;
  }
};
var AssetNative = class extends AssetBase {
  type = "assetTypeNative";
  get value() {
    return null;
  }
  toXdrObject() {
    return { type: 0 };
  }
};
var AssetCreditAlphanum4 = class extends AssetBase {
  type = "assetTypeCreditAlphanum4";
  alphaNum4;
  constructor(alphaNum4) {
    super();
    this.alphaNum4 = alphaNum4;
  }
  get value() {
    return this.alphaNum4;
  }
  toXdrObject() {
    return { type: 1, alphaNum4: this.alphaNum4.toXdrObject() };
  }
};
var AssetCreditAlphanum12 = class extends AssetBase {
  type = "assetTypeCreditAlphanum12";
  alphaNum12;
  constructor(alphaNum12) {
    super();
    this.alphaNum12 = alphaNum12;
  }
  get value() {
    return this.alphaNum12;
  }
  toXdrObject() {
    return { type: 2, alphaNum12: this.alphaNum12.toXdrObject() };
  }
};
var Asset$1 = AssetBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/signature.js
var Signature = class _Signature extends BytesValue {
  static encoding = "hex";
  static schema = varOpaque(64, "Signature");
  static fromXdrObject(wire) {
    return new _Signature(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/hash.js
var Hash = class _Hash extends BytesValue {
  static byteLength = 32;
  static encoding = "hex";
  static schema = opaque(32, "Hash");
  static fromXdrObject(wire) {
    return new _Hash(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/envelope-type.js
var EnvelopeType = class _EnvelopeType extends EnumValue {
  static envelopeTypeTxV0 = new _EnvelopeType("envelopeTypeTxV0", 0);
  static envelopeTypeScp = new _EnvelopeType("envelopeTypeScp", 1);
  static envelopeTypeTx = new _EnvelopeType("envelopeTypeTx", 2);
  static envelopeTypeAuth = new _EnvelopeType("envelopeTypeAuth", 3);
  static envelopeTypeScpvalue = new _EnvelopeType(
    "envelopeTypeScpvalue",
    4
  );
  static envelopeTypeTxFeeBump = new _EnvelopeType(
    "envelopeTypeTxFeeBump",
    5
  );
  static envelopeTypeOpId = new _EnvelopeType("envelopeTypeOpId", 6);
  static envelopeTypePoolRevokeOpId = new _EnvelopeType(
    "envelopeTypePoolRevokeOpId",
    7
  );
  static envelopeTypeContractId = new _EnvelopeType(
    "envelopeTypeContractId",
    8
  );
  static envelopeTypeSorobanAuthorization = new _EnvelopeType(
    "envelopeTypeSorobanAuthorization",
    9
  );
  static envelopeTypeSorobanAuthorizationWithAddress = new _EnvelopeType("envelopeTypeSorobanAuthorizationWithAddress", 10);
  static schema = withMemberPrefix(
    enumType("EnvelopeType", {
      envelopeTypeTxV0: 0,
      envelopeTypeScp: 1,
      envelopeTypeTx: 2,
      envelopeTypeAuth: 3,
      envelopeTypeScpvalue: 4,
      envelopeTypeTxFeeBump: 5,
      envelopeTypeOpId: 6,
      envelopeTypePoolRevokeOpId: 7,
      envelopeTypeContractId: 8,
      envelopeTypeSorobanAuthorization: 9,
      envelopeTypeSorobanAuthorizationWithAddress: 10
    }),
    "envelopeType"
  );
  static fromValue(value) {
    return enumFromValue(
      "EnvelopeType",
      _EnvelopeType.schema,
      _EnvelopeType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("EnvelopeType", _EnvelopeType, name);
  }
  static fromXdrObject(wire) {
    return _EnvelopeType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/time-bounds.js
var TimeBounds = class _TimeBounds extends XdrValue {
  minTime;
  maxTime;
  static schema = struct("TimeBounds", {
    minTime: uint64(),
    maxTime: uint64()
  });
  constructor(input) {
    super();
    this.minTime = input.minTime;
    this.maxTime = input.maxTime;
  }
  toXdrObject() {
    return {
      minTime: this.minTime,
      maxTime: this.maxTime
    };
  }
  static fromXdrObject(wire) {
    return new _TimeBounds({
      minTime: wire.minTime,
      maxTime: wire.maxTime
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/memo-type.js
var MemoType = class _MemoType extends EnumValue {
  static memoNone = new _MemoType("memoNone", 0);
  static memoText = new _MemoType("memoText", 1);
  static memoId = new _MemoType("memoId", 2);
  static memoHash = new _MemoType("memoHash", 3);
  static memoReturn = new _MemoType("memoReturn", 4);
  static schema = withMemberPrefix(
    enumType("MemoType", {
      memoNone: 0,
      memoText: 1,
      memoId: 2,
      memoHash: 3,
      memoReturn: 4
    }),
    "memo"
  );
  static fromValue(value) {
    return enumFromValue("MemoType", _MemoType.schema, _MemoType, value);
  }
  static fromName(name) {
    return enumFromName("MemoType", _MemoType, name);
  }
  static fromXdrObject(wire) {
    return _MemoType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/memo.js
var MemoBase = class _MemoBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _MemoBase) {
      throw new TypeError(
        "new xdr.Memo(...) is not supported: XDR unions are built from per-variant factories. Call xdr.Memo.memoNone() (or another arm factory) instead."
      );
    }
  }
  static schema = union("Memo", {
    switchOn: MemoType.schema,
    cases: [
      case_("memoNone", 0, void_()),
      case_("memoText", 1, field("text", xdrString(28))),
      case_("memoId", 2, field("id", uint64())),
      case_("memoHash", 3, field("hash", Hash.schema)),
      case_("memoReturn", 4, field("retHash", Hash.schema))
    ]
  });
  static memoNone() {
    return new MemoNone();
  }
  static memoText(text) {
    return new MemoText(text);
  }
  static memoId(id) {
    return new MemoId(id);
  }
  static memoHash(hash2) {
    return new MemoHash(hash2);
  }
  static memoReturn(retHash) {
    return new MemoReturn(retHash);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new MemoNone();
      case 1:
        return new MemoText(wire.text);
      case 2:
        return new MemoId(wire.id);
      case 3:
        return new MemoHash(Hash.fromXdrObject(wire.hash));
      case 4:
        return new MemoReturn(Hash.fromXdrObject(wire.retHash));
    }
    throw new XdrError(
      `Memo: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete Memo variant.
   * Use this instead of `instanceof Memo`: the exported `Memo` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `Memo.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _MemoBase;
  }
};
var MemoNone = class extends MemoBase {
  type = "memoNone";
  get value() {
    return null;
  }
  toXdrObject() {
    return { type: 0 };
  }
};
var MemoText = class extends MemoBase {
  type = "memoText";
  text;
  constructor(text) {
    super();
    this.text = text instanceof XdrString ? text : new XdrString(text);
  }
  /**
   * Decodes `text` leniently: invalid bytes become U+FFFD, so a
   * value rebuilt from this string can differ on the wire. Use
   * `text` to keep the bytes.
   */
  get value() {
    return this.text.toString();
  }
  toXdrObject() {
    return { type: 1, text: this.text };
  }
};
var MemoId = class extends MemoBase {
  type = "memoId";
  id;
  constructor(id) {
    super();
    this.id = id;
  }
  get value() {
    return this.id;
  }
  toXdrObject() {
    return { type: 2, id: this.id };
  }
};
var MemoHash = class extends MemoBase {
  type = "memoHash";
  hash;
  constructor(hash2) {
    super();
    this.hash = hash2 instanceof Hash ? hash2 : new Hash(hash2);
  }
  get value() {
    return this.hash;
  }
  toXdrObject() {
    return { type: 3, hash: this.hash.toXdrObject() };
  }
};
var MemoReturn = class extends MemoBase {
  type = "memoReturn";
  retHash;
  constructor(retHash) {
    super();
    this.retHash = retHash instanceof Hash ? retHash : new Hash(retHash);
  }
  get value() {
    return this.retHash;
  }
  toXdrObject() {
    return { type: 4, retHash: this.retHash.toXdrObject() };
  }
};
var Memo$1 = MemoBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/crypto-key-type.js
var CryptoKeyType = class _CryptoKeyType extends EnumValue {
  static keyTypeEd25519 = new _CryptoKeyType("keyTypeEd25519", 0);
  static keyTypePreAuthTx = new _CryptoKeyType("keyTypePreAuthTx", 1);
  static keyTypeHashX = new _CryptoKeyType("keyTypeHashX", 2);
  static keyTypeEd25519SignedPayload = new _CryptoKeyType(
    "keyTypeEd25519SignedPayload",
    3
  );
  static keyTypeMuxedEd25519 = new _CryptoKeyType(
    "keyTypeMuxedEd25519",
    256
  );
  static schema = withMemberPrefix(
    enumType("CryptoKeyType", {
      keyTypeEd25519: 0,
      keyTypePreAuthTx: 1,
      keyTypeHashX: 2,
      keyTypeEd25519SignedPayload: 3,
      keyTypeMuxedEd25519: 256
    }),
    "keyType"
  );
  static fromValue(value) {
    return enumFromValue(
      "CryptoKeyType",
      _CryptoKeyType.schema,
      _CryptoKeyType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("CryptoKeyType", _CryptoKeyType, name);
  }
  static fromXdrObject(wire) {
    return _CryptoKeyType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/muxed-account-med25519.js
var MuxedAccountMed25519 = class _MuxedAccountMed25519 extends XdrValue {
  id;
  ed25519;
  static schema = struct(
    "MuxedAccountMed25519",
    {
      id: uint64(),
      ed25519: Uint256Bytes.schema
    }
  );
  constructor(input) {
    super();
    this.id = input.id;
    this.ed25519 = input.ed25519 instanceof Uint256Bytes ? input.ed25519 : new Uint256Bytes(input.ed25519);
  }
  toXdrObject() {
    return {
      id: this.id,
      ed25519: this.ed25519.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _MuxedAccountMed25519({
      id: wire.id,
      ed25519: Uint256Bytes.fromXdrObject(wire.ed25519)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/muxed-account.js
var MuxedAccountBase = class _MuxedAccountBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _MuxedAccountBase) {
      throw new TypeError(
        "new xdr.MuxedAccount(...) is not supported: XDR unions are built from per-variant factories. Call xdr.MuxedAccount.keyTypeEd25519(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union("MuxedAccount", {
    switchOn: CryptoKeyType.schema,
    cases: [
      case_("keyTypeEd25519", 0, field("ed25519", Uint256Bytes.schema)),
      case_(
        "keyTypeMuxedEd25519",
        256,
        field("med25519", MuxedAccountMed25519.schema)
      )
    ]
  });
  static keyTypeEd25519(ed25519) {
    return new MuxedAccountEd25519(ed25519);
  }
  static keyTypeMuxedEd25519(med25519) {
    return new MuxedAccountMuxedEd25519(med25519);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new MuxedAccountEd25519(
          Uint256Bytes.fromXdrObject(wire.ed25519)
        );
      case 256:
        return new MuxedAccountMuxedEd25519(
          MuxedAccountMed25519.fromXdrObject(wire.med25519)
        );
    }
    throw new XdrError(
      `MuxedAccount: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete MuxedAccount variant.
   * Use this instead of `instanceof MuxedAccount`: the exported `MuxedAccount` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `MuxedAccount.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _MuxedAccountBase;
  }
};
var MuxedAccountEd25519 = class extends MuxedAccountBase {
  type = "keyTypeEd25519";
  ed25519;
  constructor(ed25519) {
    super();
    this.ed25519 = ed25519 instanceof Uint256Bytes ? ed25519 : new Uint256Bytes(ed25519);
  }
  get value() {
    return this.ed25519;
  }
  toXdrObject() {
    return { type: 0, ed25519: this.ed25519.toXdrObject() };
  }
};
var MuxedAccountMuxedEd25519 = class extends MuxedAccountBase {
  type = "keyTypeMuxedEd25519";
  med25519;
  constructor(med25519) {
    super();
    this.med25519 = med25519;
  }
  get value() {
    return this.med25519;
  }
  toXdrObject() {
    return { type: 256, med25519: this.med25519.toXdrObject() };
  }
};
var MuxedAccount = MuxedAccountBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/operation-type.js
var OperationType = class _OperationType extends EnumValue {
  static createAccount = new _OperationType("createAccount", 0);
  static payment = new _OperationType("payment", 1);
  static pathPaymentStrictReceive = new _OperationType(
    "pathPaymentStrictReceive",
    2
  );
  static manageSellOffer = new _OperationType("manageSellOffer", 3);
  static createPassiveSellOffer = new _OperationType(
    "createPassiveSellOffer",
    4
  );
  static setOptions = new _OperationType("setOptions", 5);
  static changeTrust = new _OperationType("changeTrust", 6);
  static allowTrust = new _OperationType("allowTrust", 7);
  static accountMerge = new _OperationType("accountMerge", 8);
  static inflation = new _OperationType("inflation", 9);
  static manageData = new _OperationType("manageData", 10);
  static bumpSequence = new _OperationType("bumpSequence", 11);
  static manageBuyOffer = new _OperationType("manageBuyOffer", 12);
  static pathPaymentStrictSend = new _OperationType(
    "pathPaymentStrictSend",
    13
  );
  static createClaimableBalance = new _OperationType(
    "createClaimableBalance",
    14
  );
  static claimClaimableBalance = new _OperationType(
    "claimClaimableBalance",
    15
  );
  static beginSponsoringFutureReserves = new _OperationType(
    "beginSponsoringFutureReserves",
    16
  );
  static endSponsoringFutureReserves = new _OperationType(
    "endSponsoringFutureReserves",
    17
  );
  static revokeSponsorship = new _OperationType(
    "revokeSponsorship",
    18
  );
  static clawback = new _OperationType("clawback", 19);
  static clawbackClaimableBalance = new _OperationType(
    "clawbackClaimableBalance",
    20
  );
  static setTrustLineFlags = new _OperationType(
    "setTrustLineFlags",
    21
  );
  static liquidityPoolDeposit = new _OperationType(
    "liquidityPoolDeposit",
    22
  );
  static liquidityPoolWithdraw = new _OperationType(
    "liquidityPoolWithdraw",
    23
  );
  static invokeHostFunction = new _OperationType(
    "invokeHostFunction",
    24
  );
  static extendFootprintTtl = new _OperationType(
    "extendFootprintTtl",
    25
  );
  static restoreFootprint = new _OperationType("restoreFootprint", 26);
  static schema = enumType("OperationType", {
    createAccount: 0,
    payment: 1,
    pathPaymentStrictReceive: 2,
    manageSellOffer: 3,
    createPassiveSellOffer: 4,
    setOptions: 5,
    changeTrust: 6,
    allowTrust: 7,
    accountMerge: 8,
    inflation: 9,
    manageData: 10,
    bumpSequence: 11,
    manageBuyOffer: 12,
    pathPaymentStrictSend: 13,
    createClaimableBalance: 14,
    claimClaimableBalance: 15,
    beginSponsoringFutureReserves: 16,
    endSponsoringFutureReserves: 17,
    revokeSponsorship: 18,
    clawback: 19,
    clawbackClaimableBalance: 20,
    setTrustLineFlags: 21,
    liquidityPoolDeposit: 22,
    liquidityPoolWithdraw: 23,
    invokeHostFunction: 24,
    extendFootprintTtl: 25,
    restoreFootprint: 26
  });
  static fromValue(value) {
    return enumFromValue(
      "OperationType",
      _OperationType.schema,
      _OperationType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("OperationType", _OperationType, name);
  }
  static fromXdrObject(wire) {
    return _OperationType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/create-account-op.js
var CreateAccountOp = class _CreateAccountOp extends XdrValue {
  destination;
  startingBalance;
  static schema = struct(
    "CreateAccountOp",
    {
      destination: PublicKey.schema,
      startingBalance: int64()
    }
  );
  constructor(input) {
    super();
    this.destination = input.destination;
    this.startingBalance = input.startingBalance;
  }
  toXdrObject() {
    return {
      destination: this.destination.toXdrObject(),
      startingBalance: this.startingBalance
    };
  }
  static fromXdrObject(wire) {
    return new _CreateAccountOp({
      destination: PublicKey.fromXdrObject(wire.destination),
      startingBalance: wire.startingBalance
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/payment-op.js
var PaymentOp = class _PaymentOp extends XdrValue {
  destination;
  asset;
  amount;
  static schema = struct("PaymentOp", {
    destination: MuxedAccount.schema,
    asset: Asset$1.schema,
    amount: int64()
  });
  constructor(input) {
    super();
    this.destination = input.destination;
    this.asset = input.asset;
    this.amount = input.amount;
  }
  toXdrObject() {
    return {
      destination: this.destination.toXdrObject(),
      asset: this.asset.toXdrObject(),
      amount: this.amount
    };
  }
  static fromXdrObject(wire) {
    return new _PaymentOp({
      destination: MuxedAccount.fromXdrObject(wire.destination),
      asset: Asset$1.fromXdrObject(wire.asset),
      amount: wire.amount
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/path-payment-strict-receive-op.js
var PathPaymentStrictReceiveOp = class _PathPaymentStrictReceiveOp extends XdrValue {
  sendAsset;
  sendMax;
  destination;
  destAsset;
  destAmount;
  path;
  static schema = struct(
    "PathPaymentStrictReceiveOp",
    {
      sendAsset: Asset$1.schema,
      sendMax: int64(),
      destination: MuxedAccount.schema,
      destAsset: Asset$1.schema,
      destAmount: int64(),
      path: array(Asset$1.schema, 5)
    }
  );
  constructor(input) {
    super();
    this.sendAsset = input.sendAsset;
    this.sendMax = input.sendMax;
    this.destination = input.destination;
    this.destAsset = input.destAsset;
    this.destAmount = input.destAmount;
    this.path = input.path;
  }
  toXdrObject() {
    return {
      sendAsset: this.sendAsset.toXdrObject(),
      sendMax: this.sendMax,
      destination: this.destination.toXdrObject(),
      destAsset: this.destAsset.toXdrObject(),
      destAmount: this.destAmount,
      path: this.path.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _PathPaymentStrictReceiveOp({
      sendAsset: Asset$1.fromXdrObject(wire.sendAsset),
      sendMax: wire.sendMax,
      destination: MuxedAccount.fromXdrObject(wire.destination),
      destAsset: Asset$1.fromXdrObject(wire.destAsset),
      destAmount: wire.destAmount,
      path: wire.path.map((w) => Asset$1.fromXdrObject(w))
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/price.js
var Price = class _Price extends XdrValue {
  n;
  d;
  static schema = struct("Price", {
    n: int32(),
    d: int32()
  });
  constructor(input) {
    super();
    this.n = input.n;
    this.d = input.d;
  }
  toXdrObject() {
    return {
      n: this.n,
      d: this.d
    };
  }
  static fromXdrObject(wire) {
    return new _Price({
      n: wire.n,
      d: wire.d
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/manage-sell-offer-op.js
var ManageSellOfferOp = class _ManageSellOfferOp extends XdrValue {
  selling;
  buying;
  amount;
  price;
  offerId;
  static schema = struct(
    "ManageSellOfferOp",
    {
      selling: Asset$1.schema,
      buying: Asset$1.schema,
      amount: int64(),
      price: Price.schema,
      offerId: int64()
    }
  );
  constructor(input) {
    super();
    this.selling = input.selling;
    this.buying = input.buying;
    this.amount = input.amount;
    this.price = input.price;
    this.offerId = input.offerId;
  }
  toXdrObject() {
    return {
      selling: this.selling.toXdrObject(),
      buying: this.buying.toXdrObject(),
      amount: this.amount,
      price: this.price.toXdrObject(),
      offerId: this.offerId
    };
  }
  static fromXdrObject(wire) {
    return new _ManageSellOfferOp({
      selling: Asset$1.fromXdrObject(wire.selling),
      buying: Asset$1.fromXdrObject(wire.buying),
      amount: wire.amount,
      price: Price.fromXdrObject(wire.price),
      offerId: wire.offerId
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/create-passive-sell-offer-op.js
var CreatePassiveSellOfferOp = class _CreatePassiveSellOfferOp extends XdrValue {
  selling;
  buying;
  amount;
  price;
  static schema = struct(
    "CreatePassiveSellOfferOp",
    {
      selling: Asset$1.schema,
      buying: Asset$1.schema,
      amount: int64(),
      price: Price.schema
    }
  );
  constructor(input) {
    super();
    this.selling = input.selling;
    this.buying = input.buying;
    this.amount = input.amount;
    this.price = input.price;
  }
  toXdrObject() {
    return {
      selling: this.selling.toXdrObject(),
      buying: this.buying.toXdrObject(),
      amount: this.amount,
      price: this.price.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _CreatePassiveSellOfferOp({
      selling: Asset$1.fromXdrObject(wire.selling),
      buying: Asset$1.fromXdrObject(wire.buying),
      amount: wire.amount,
      price: Price.fromXdrObject(wire.price)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/set-options-op.js
var SetOptionsOp = class _SetOptionsOp extends XdrValue {
  inflationDest;
  clearFlags;
  setFlags;
  masterWeight;
  lowThreshold;
  medThreshold;
  highThreshold;
  homeDomain;
  signer;
  static schema = struct("SetOptionsOp", {
    inflationDest: option(PublicKey.schema),
    clearFlags: option(uint32()),
    setFlags: option(uint32()),
    masterWeight: option(uint32()),
    lowThreshold: option(uint32()),
    medThreshold: option(uint32()),
    highThreshold: option(uint32()),
    homeDomain: option(xdrString(32)),
    signer: option(Signer.schema)
  });
  constructor(input) {
    super();
    this.inflationDest = input.inflationDest;
    this.clearFlags = input.clearFlags;
    this.setFlags = input.setFlags;
    this.masterWeight = input.masterWeight;
    this.lowThreshold = input.lowThreshold;
    this.medThreshold = input.medThreshold;
    this.highThreshold = input.highThreshold;
    this.homeDomain = input.homeDomain === null ? null : input.homeDomain instanceof XdrString ? input.homeDomain : new XdrString(input.homeDomain);
    this.signer = input.signer;
  }
  toXdrObject() {
    return {
      inflationDest: this.inflationDest === null ? null : this.inflationDest.toXdrObject(),
      clearFlags: this.clearFlags,
      setFlags: this.setFlags,
      masterWeight: this.masterWeight,
      lowThreshold: this.lowThreshold,
      medThreshold: this.medThreshold,
      highThreshold: this.highThreshold,
      homeDomain: this.homeDomain,
      signer: this.signer === null ? null : this.signer.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _SetOptionsOp({
      inflationDest: wire.inflationDest === null ? null : PublicKey.fromXdrObject(wire.inflationDest),
      clearFlags: wire.clearFlags,
      setFlags: wire.setFlags,
      masterWeight: wire.masterWeight,
      lowThreshold: wire.lowThreshold,
      medThreshold: wire.medThreshold,
      highThreshold: wire.highThreshold,
      homeDomain: wire.homeDomain,
      signer: wire.signer === null ? null : Signer.fromXdrObject(wire.signer)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/liquidity-pool-type.js
var LiquidityPoolType = class _LiquidityPoolType extends EnumValue {
  static liquidityPoolConstantProduct = new _LiquidityPoolType(
    "liquidityPoolConstantProduct",
    0
  );
  static schema = enumType("LiquidityPoolType", {
    liquidityPoolConstantProduct: 0
  });
  static fromValue(value) {
    return enumFromValue(
      "LiquidityPoolType",
      _LiquidityPoolType.schema,
      _LiquidityPoolType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("LiquidityPoolType", _LiquidityPoolType, name);
  }
  static fromXdrObject(wire) {
    return _LiquidityPoolType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/liquidity-pool-constant-product-parameters.js
var LiquidityPoolConstantProductParameters = class _LiquidityPoolConstantProductParameters extends XdrValue {
  assetA;
  assetB;
  fee;
  static schema = struct("LiquidityPoolConstantProductParameters", {
    assetA: Asset$1.schema,
    assetB: Asset$1.schema,
    fee: int32()
  });
  constructor(input) {
    super();
    this.assetA = input.assetA;
    this.assetB = input.assetB;
    this.fee = input.fee;
  }
  toXdrObject() {
    return {
      assetA: this.assetA.toXdrObject(),
      assetB: this.assetB.toXdrObject(),
      fee: this.fee
    };
  }
  static fromXdrObject(wire) {
    return new _LiquidityPoolConstantProductParameters({
      assetA: Asset$1.fromXdrObject(wire.assetA),
      assetB: Asset$1.fromXdrObject(wire.assetB),
      fee: wire.fee
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/liquidity-pool-parameters.js
var LiquidityPoolParametersBase = class _LiquidityPoolParametersBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _LiquidityPoolParametersBase) {
      throw new TypeError(
        "new xdr.LiquidityPoolParameters(...) is not supported: XDR unions are built from per-variant factories. Call xdr.LiquidityPoolParameters.liquidityPoolConstantProduct(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "LiquidityPoolParameters",
    {
      switchOn: LiquidityPoolType.schema,
      cases: [
        case_(
          "liquidityPoolConstantProduct",
          0,
          field(
            "constantProduct",
            LiquidityPoolConstantProductParameters.schema
          )
        )
      ]
    }
  );
  static liquidityPoolConstantProduct(constantProduct) {
    return new LiquidityPoolParametersLiquidityPoolConstantProduct(
      constantProduct
    );
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new LiquidityPoolParametersLiquidityPoolConstantProduct(
          LiquidityPoolConstantProductParameters.fromXdrObject(
            wire.constantProduct
          )
        );
    }
    throw new XdrError(
      `LiquidityPoolParameters: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete LiquidityPoolParameters variant.
   * Use this instead of `instanceof LiquidityPoolParameters`: the exported `LiquidityPoolParameters` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `LiquidityPoolParameters.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _LiquidityPoolParametersBase;
  }
};
var LiquidityPoolParametersLiquidityPoolConstantProduct = class extends LiquidityPoolParametersBase {
  type = "liquidityPoolConstantProduct";
  constantProduct;
  constructor(constantProduct) {
    super();
    this.constantProduct = constantProduct;
  }
  get value() {
    return this.constantProduct;
  }
  toXdrObject() {
    return { type: 0, constantProduct: this.constantProduct.toXdrObject() };
  }
};
var LiquidityPoolParameters = LiquidityPoolParametersBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/change-trust-asset.js
var ChangeTrustAssetBase = class _ChangeTrustAssetBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _ChangeTrustAssetBase) {
      throw new TypeError(
        "new xdr.ChangeTrustAsset(...) is not supported: XDR unions are built from per-variant factories. Call xdr.ChangeTrustAsset.assetTypeNative() (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "ChangeTrustAsset",
    {
      switchOn: AssetType.schema,
      cases: [
        case_("assetTypeNative", 0, void_()),
        case_(
          "assetTypeCreditAlphanum4",
          1,
          field("alphaNum4", AlphaNum4.schema)
        ),
        case_(
          "assetTypeCreditAlphanum12",
          2,
          field("alphaNum12", AlphaNum12.schema)
        ),
        case_(
          "assetTypePoolShare",
          3,
          field("liquidityPool", LiquidityPoolParameters.schema)
        )
      ]
    }
  );
  static assetTypeNative() {
    return new ChangeTrustAssetNative();
  }
  static assetTypeCreditAlphanum4(alphaNum4) {
    return new ChangeTrustAssetCreditAlphanum4(alphaNum4);
  }
  static assetTypeCreditAlphanum12(alphaNum12) {
    return new ChangeTrustAssetCreditAlphanum12(alphaNum12);
  }
  static assetTypePoolShare(liquidityPool) {
    return new ChangeTrustAssetPoolShare(liquidityPool);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new ChangeTrustAssetNative();
      case 1:
        return new ChangeTrustAssetCreditAlphanum4(
          AlphaNum4.fromXdrObject(wire.alphaNum4)
        );
      case 2:
        return new ChangeTrustAssetCreditAlphanum12(
          AlphaNum12.fromXdrObject(wire.alphaNum12)
        );
      case 3:
        return new ChangeTrustAssetPoolShare(
          LiquidityPoolParameters.fromXdrObject(wire.liquidityPool)
        );
    }
    throw new XdrError(
      `ChangeTrustAsset: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete ChangeTrustAsset variant.
   * Use this instead of `instanceof ChangeTrustAsset`: the exported `ChangeTrustAsset` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `ChangeTrustAsset.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _ChangeTrustAssetBase;
  }
};
var ChangeTrustAssetNative = class extends ChangeTrustAssetBase {
  type = "assetTypeNative";
  get value() {
    return null;
  }
  toXdrObject() {
    return { type: 0 };
  }
};
var ChangeTrustAssetCreditAlphanum4 = class extends ChangeTrustAssetBase {
  type = "assetTypeCreditAlphanum4";
  alphaNum4;
  constructor(alphaNum4) {
    super();
    this.alphaNum4 = alphaNum4;
  }
  get value() {
    return this.alphaNum4;
  }
  toXdrObject() {
    return { type: 1, alphaNum4: this.alphaNum4.toXdrObject() };
  }
};
var ChangeTrustAssetCreditAlphanum12 = class extends ChangeTrustAssetBase {
  type = "assetTypeCreditAlphanum12";
  alphaNum12;
  constructor(alphaNum12) {
    super();
    this.alphaNum12 = alphaNum12;
  }
  get value() {
    return this.alphaNum12;
  }
  toXdrObject() {
    return { type: 2, alphaNum12: this.alphaNum12.toXdrObject() };
  }
};
var ChangeTrustAssetPoolShare = class extends ChangeTrustAssetBase {
  type = "assetTypePoolShare";
  liquidityPool;
  constructor(liquidityPool) {
    super();
    this.liquidityPool = liquidityPool;
  }
  get value() {
    return this.liquidityPool;
  }
  toXdrObject() {
    return { type: 3, liquidityPool: this.liquidityPool.toXdrObject() };
  }
};
var ChangeTrustAsset = ChangeTrustAssetBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/change-trust-op.js
var ChangeTrustOp = class _ChangeTrustOp extends XdrValue {
  line;
  limit;
  static schema = struct("ChangeTrustOp", {
    line: ChangeTrustAsset.schema,
    limit: int64()
  });
  constructor(input) {
    super();
    this.line = input.line;
    this.limit = input.limit;
  }
  toXdrObject() {
    return {
      line: this.line.toXdrObject(),
      limit: this.limit
    };
  }
  static fromXdrObject(wire) {
    return new _ChangeTrustOp({
      line: ChangeTrustAsset.fromXdrObject(wire.line),
      limit: wire.limit
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/data-value.js
var DataValue = class _DataValue extends BytesValue {
  static encoding = "hex";
  static schema = varOpaque(64, "DataValue");
  static fromXdrObject(wire) {
    return new _DataValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/manage-data-op.js
var ManageDataOp = class _ManageDataOp extends XdrValue {
  dataName;
  dataValue;
  static schema = struct("ManageDataOp", {
    dataName: xdrString(64),
    dataValue: option(DataValue.schema)
  });
  constructor(input) {
    super();
    this.dataName = input.dataName instanceof XdrString ? input.dataName : new XdrString(input.dataName);
    this.dataValue = input.dataValue === null ? null : input.dataValue instanceof DataValue ? input.dataValue : new DataValue(input.dataValue);
  }
  toXdrObject() {
    return {
      dataName: this.dataName,
      dataValue: this.dataValue === null ? null : this.dataValue.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _ManageDataOp({
      dataName: wire.dataName,
      dataValue: wire.dataValue === null ? null : DataValue.fromXdrObject(wire.dataValue)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/bump-sequence-op.js
var BumpSequenceOp = class _BumpSequenceOp extends XdrValue {
  bumpTo;
  static schema = struct(
    "BumpSequenceOp",
    {
      bumpTo: int64()
    }
  );
  constructor(input) {
    super();
    this.bumpTo = input.bumpTo;
  }
  toXdrObject() {
    return {
      bumpTo: this.bumpTo
    };
  }
  static fromXdrObject(wire) {
    return new _BumpSequenceOp({
      bumpTo: wire.bumpTo
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/manage-buy-offer-op.js
var ManageBuyOfferOp = class _ManageBuyOfferOp extends XdrValue {
  selling;
  buying;
  buyAmount;
  price;
  offerId;
  static schema = struct(
    "ManageBuyOfferOp",
    {
      selling: Asset$1.schema,
      buying: Asset$1.schema,
      buyAmount: int64(),
      price: Price.schema,
      offerId: int64()
    }
  );
  constructor(input) {
    super();
    this.selling = input.selling;
    this.buying = input.buying;
    this.buyAmount = input.buyAmount;
    this.price = input.price;
    this.offerId = input.offerId;
  }
  toXdrObject() {
    return {
      selling: this.selling.toXdrObject(),
      buying: this.buying.toXdrObject(),
      buyAmount: this.buyAmount,
      price: this.price.toXdrObject(),
      offerId: this.offerId
    };
  }
  static fromXdrObject(wire) {
    return new _ManageBuyOfferOp({
      selling: Asset$1.fromXdrObject(wire.selling),
      buying: Asset$1.fromXdrObject(wire.buying),
      buyAmount: wire.buyAmount,
      price: Price.fromXdrObject(wire.price),
      offerId: wire.offerId
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/path-payment-strict-send-op.js
var PathPaymentStrictSendOp = class _PathPaymentStrictSendOp extends XdrValue {
  sendAsset;
  sendAmount;
  destination;
  destAsset;
  destMin;
  path;
  static schema = struct(
    "PathPaymentStrictSendOp",
    {
      sendAsset: Asset$1.schema,
      sendAmount: int64(),
      destination: MuxedAccount.schema,
      destAsset: Asset$1.schema,
      destMin: int64(),
      path: array(Asset$1.schema, 5)
    }
  );
  constructor(input) {
    super();
    this.sendAsset = input.sendAsset;
    this.sendAmount = input.sendAmount;
    this.destination = input.destination;
    this.destAsset = input.destAsset;
    this.destMin = input.destMin;
    this.path = input.path;
  }
  toXdrObject() {
    return {
      sendAsset: this.sendAsset.toXdrObject(),
      sendAmount: this.sendAmount,
      destination: this.destination.toXdrObject(),
      destAsset: this.destAsset.toXdrObject(),
      destMin: this.destMin,
      path: this.path.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _PathPaymentStrictSendOp({
      sendAsset: Asset$1.fromXdrObject(wire.sendAsset),
      sendAmount: wire.sendAmount,
      destination: MuxedAccount.fromXdrObject(wire.destination),
      destAsset: Asset$1.fromXdrObject(wire.destAsset),
      destMin: wire.destMin,
      path: wire.path.map((w) => Asset$1.fromXdrObject(w))
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/claimant-type.js
var ClaimantType = class _ClaimantType extends EnumValue {
  static claimantTypeV0 = new _ClaimantType("claimantTypeV0", 0);
  static schema = enumType("ClaimantType", {
    claimantTypeV0: 0
  });
  static fromValue(value) {
    return enumFromValue(
      "ClaimantType",
      _ClaimantType.schema,
      _ClaimantType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("ClaimantType", _ClaimantType, name);
  }
  static fromXdrObject(wire) {
    return _ClaimantType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/claim-predicate-type.js
var ClaimPredicateType = class _ClaimPredicateType extends EnumValue {
  static claimPredicateUnconditional = new _ClaimPredicateType(
    "claimPredicateUnconditional",
    0
  );
  static claimPredicateAnd = new _ClaimPredicateType(
    "claimPredicateAnd",
    1
  );
  static claimPredicateOr = new _ClaimPredicateType(
    "claimPredicateOr",
    2
  );
  static claimPredicateNot = new _ClaimPredicateType(
    "claimPredicateNot",
    3
  );
  static claimPredicateBeforeAbsoluteTime = new _ClaimPredicateType(
    "claimPredicateBeforeAbsoluteTime",
    4
  );
  static claimPredicateBeforeRelativeTime = new _ClaimPredicateType(
    "claimPredicateBeforeRelativeTime",
    5
  );
  static schema = withMemberPrefix(
    enumType("ClaimPredicateType", {
      claimPredicateUnconditional: 0,
      claimPredicateAnd: 1,
      claimPredicateOr: 2,
      claimPredicateNot: 3,
      claimPredicateBeforeAbsoluteTime: 4,
      claimPredicateBeforeRelativeTime: 5
    }),
    "claimPredicate"
  );
  static fromValue(value) {
    return enumFromValue(
      "ClaimPredicateType",
      _ClaimPredicateType.schema,
      _ClaimPredicateType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("ClaimPredicateType", _ClaimPredicateType, name);
  }
  static fromXdrObject(wire) {
    return _ClaimPredicateType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/claim-predicate.js
var ClaimPredicateBase = class _ClaimPredicateBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _ClaimPredicateBase) {
      throw new TypeError(
        "new xdr.ClaimPredicate(...) is not supported: XDR unions are built from per-variant factories. Call xdr.ClaimPredicate.claimPredicateUnconditional() (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "ClaimPredicate",
    {
      switchOn: ClaimPredicateType.schema,
      cases: [
        case_("claimPredicateUnconditional", 0, void_()),
        case_(
          "claimPredicateAnd",
          1,
          field(
            "andPredicates",
            array(
              lazy(() => ClaimPredicate.schema),
              2
            )
          )
        ),
        case_(
          "claimPredicateOr",
          2,
          field(
            "orPredicates",
            array(
              lazy(() => ClaimPredicate.schema),
              2
            )
          )
        ),
        case_(
          "claimPredicateNot",
          3,
          field("notPredicate", option(lazy(() => ClaimPredicate.schema)))
        ),
        case_(
          "claimPredicateBeforeAbsoluteTime",
          4,
          field("absBefore", int64())
        ),
        case_(
          "claimPredicateBeforeRelativeTime",
          5,
          field("relBefore", int64())
        )
      ]
    }
  );
  static claimPredicateUnconditional() {
    return new ClaimPredicateUnconditional();
  }
  static claimPredicateAnd(andPredicates) {
    return new ClaimPredicateAnd(andPredicates);
  }
  static claimPredicateOr(orPredicates) {
    return new ClaimPredicateOr(orPredicates);
  }
  static claimPredicateNot(notPredicate) {
    return new ClaimPredicateNot(notPredicate);
  }
  static claimPredicateBeforeAbsoluteTime(absBefore) {
    return new ClaimPredicateBeforeAbsoluteTime(absBefore);
  }
  static claimPredicateBeforeRelativeTime(relBefore) {
    return new ClaimPredicateBeforeRelativeTime(relBefore);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new ClaimPredicateUnconditional();
      case 1:
        return new ClaimPredicateAnd(
          wire.andPredicates.map((w) => ClaimPredicate.fromXdrObject(w))
        );
      case 2:
        return new ClaimPredicateOr(
          wire.orPredicates.map((w) => ClaimPredicate.fromXdrObject(w))
        );
      case 3:
        return new ClaimPredicateNot(
          wire.notPredicate === null ? null : ClaimPredicate.fromXdrObject(wire.notPredicate)
        );
      case 4:
        return new ClaimPredicateBeforeAbsoluteTime(wire.absBefore);
      case 5:
        return new ClaimPredicateBeforeRelativeTime(wire.relBefore);
    }
    throw new XdrError(
      `ClaimPredicate: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete ClaimPredicate variant.
   * Use this instead of `instanceof ClaimPredicate`: the exported `ClaimPredicate` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `ClaimPredicate.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _ClaimPredicateBase;
  }
};
var ClaimPredicateUnconditional = class extends ClaimPredicateBase {
  type = "claimPredicateUnconditional";
  get value() {
    return null;
  }
  toXdrObject() {
    return { type: 0 };
  }
};
var ClaimPredicateAnd = class extends ClaimPredicateBase {
  type = "claimPredicateAnd";
  andPredicates;
  constructor(andPredicates) {
    super();
    this.andPredicates = andPredicates;
  }
  get value() {
    return this.andPredicates;
  }
  toXdrObject() {
    return {
      type: 1,
      andPredicates: this.andPredicates.map((v) => v.toXdrObject())
    };
  }
};
var ClaimPredicateOr = class extends ClaimPredicateBase {
  type = "claimPredicateOr";
  orPredicates;
  constructor(orPredicates) {
    super();
    this.orPredicates = orPredicates;
  }
  get value() {
    return this.orPredicates;
  }
  toXdrObject() {
    return {
      type: 2,
      orPredicates: this.orPredicates.map((v) => v.toXdrObject())
    };
  }
};
var ClaimPredicateNot = class extends ClaimPredicateBase {
  type = "claimPredicateNot";
  notPredicate;
  constructor(notPredicate) {
    super();
    this.notPredicate = notPredicate;
  }
  get value() {
    return this.notPredicate;
  }
  toXdrObject() {
    return {
      type: 3,
      notPredicate: this.notPredicate === null ? null : this.notPredicate.toXdrObject()
    };
  }
};
var ClaimPredicateBeforeAbsoluteTime = class extends ClaimPredicateBase {
  type = "claimPredicateBeforeAbsoluteTime";
  absBefore;
  constructor(absBefore) {
    super();
    this.absBefore = absBefore;
  }
  get value() {
    return this.absBefore;
  }
  toXdrObject() {
    return { type: 4, absBefore: this.absBefore };
  }
};
var ClaimPredicateBeforeRelativeTime = class extends ClaimPredicateBase {
  type = "claimPredicateBeforeRelativeTime";
  relBefore;
  constructor(relBefore) {
    super();
    this.relBefore = relBefore;
  }
  get value() {
    return this.relBefore;
  }
  toXdrObject() {
    return { type: 5, relBefore: this.relBefore };
  }
};
var ClaimPredicate = ClaimPredicateBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/claimant-v0.js
var ClaimantV0 = class _ClaimantV0 extends XdrValue {
  destination;
  predicate;
  static schema = struct("ClaimantV0", {
    destination: PublicKey.schema,
    predicate: ClaimPredicate.schema
  });
  constructor(input) {
    super();
    this.destination = input.destination;
    this.predicate = input.predicate;
  }
  toXdrObject() {
    return {
      destination: this.destination.toXdrObject(),
      predicate: this.predicate.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _ClaimantV0({
      destination: PublicKey.fromXdrObject(wire.destination),
      predicate: ClaimPredicate.fromXdrObject(wire.predicate)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/claimant.js
var ClaimantBase = class _ClaimantBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _ClaimantBase) {
      throw new TypeError(
        "new xdr.Claimant(...) is not supported: XDR unions are built from per-variant factories. Call xdr.Claimant.claimantTypeV0(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union("Claimant", {
    switchOn: ClaimantType.schema,
    cases: [case_("claimantTypeV0", 0, field("v0", ClaimantV0.schema))]
  });
  static claimantTypeV0(v0) {
    return new ClaimantV0Arm(v0);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new ClaimantV0Arm(ClaimantV0.fromXdrObject(wire.v0));
    }
    throw new XdrError(
      `Claimant: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete Claimant variant.
   * Use this instead of `instanceof Claimant`: the exported `Claimant` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `Claimant.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _ClaimantBase;
  }
};
var ClaimantV0Arm = class extends ClaimantBase {
  type = "claimantTypeV0";
  v0;
  constructor(v0) {
    super();
    this.v0 = v0;
  }
  get value() {
    return this.v0;
  }
  toXdrObject() {
    return { type: 0, v0: this.v0.toXdrObject() };
  }
};
var Claimant$1 = ClaimantBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/create-claimable-balance-op.js
var CreateClaimableBalanceOp = class _CreateClaimableBalanceOp extends XdrValue {
  asset;
  amount;
  claimants;
  static schema = struct(
    "CreateClaimableBalanceOp",
    {
      asset: Asset$1.schema,
      amount: int64(),
      claimants: array(Claimant$1.schema, 10)
    }
  );
  constructor(input) {
    super();
    this.asset = input.asset;
    this.amount = input.amount;
    this.claimants = input.claimants;
  }
  toXdrObject() {
    return {
      asset: this.asset.toXdrObject(),
      amount: this.amount,
      claimants: this.claimants.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _CreateClaimableBalanceOp({
      asset: Asset$1.fromXdrObject(wire.asset),
      amount: wire.amount,
      claimants: wire.claimants.map((w) => Claimant$1.fromXdrObject(w))
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/claimable-balance-id-type.js
var ClaimableBalanceIdType = class _ClaimableBalanceIdType extends EnumValue {
  static claimableBalanceIdTypeV0 = new _ClaimableBalanceIdType(
    "claimableBalanceIdTypeV0",
    0
  );
  static schema = enumType("ClaimableBalanceIdType", {
    claimableBalanceIdTypeV0: 0
  });
  static fromValue(value) {
    return enumFromValue(
      "ClaimableBalanceIdType",
      _ClaimableBalanceIdType.schema,
      _ClaimableBalanceIdType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("ClaimableBalanceIdType", _ClaimableBalanceIdType, name);
  }
  static fromXdrObject(wire) {
    return _ClaimableBalanceIdType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/claimable-balance-id.js
var ClaimableBalanceIdBase = class _ClaimableBalanceIdBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _ClaimableBalanceIdBase) {
      throw new TypeError(
        "new xdr.ClaimableBalanceId(...) is not supported: XDR unions are built from per-variant factories. Call xdr.ClaimableBalanceId.claimableBalanceIdTypeV0(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "ClaimableBalanceId",
    {
      switchOn: ClaimableBalanceIdType.schema,
      cases: [case_("claimableBalanceIdTypeV0", 0, field("v0", Hash.schema))]
    }
  );
  static claimableBalanceIdTypeV0(v0) {
    return new ClaimableBalanceIdV0(v0);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new ClaimableBalanceIdV0(Hash.fromXdrObject(wire.v0));
    }
    throw new XdrError(
      `ClaimableBalanceId: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete ClaimableBalanceId variant.
   * Use this instead of `instanceof ClaimableBalanceId`: the exported `ClaimableBalanceId` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `ClaimableBalanceId.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _ClaimableBalanceIdBase;
  }
};
var ClaimableBalanceIdV0 = class extends ClaimableBalanceIdBase {
  type = "claimableBalanceIdTypeV0";
  v0;
  constructor(v0) {
    super();
    this.v0 = v0 instanceof Hash ? v0 : new Hash(v0);
  }
  get value() {
    return this.v0;
  }
  toXdrObject() {
    return { type: 0, v0: this.v0.toXdrObject() };
  }
};
var ClaimableBalanceId = ClaimableBalanceIdBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/claim-claimable-balance-op.js
var ClaimClaimableBalanceOp = class _ClaimClaimableBalanceOp extends XdrValue {
  balanceId;
  static schema = struct(
    "ClaimClaimableBalanceOp",
    {
      balanceId: ClaimableBalanceId.schema
    }
  );
  constructor(input) {
    super();
    this.balanceId = input.balanceId;
  }
  toXdrObject() {
    return {
      balanceId: this.balanceId.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _ClaimClaimableBalanceOp({
      balanceId: ClaimableBalanceId.fromXdrObject(wire.balanceId)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/begin-sponsoring-future-reserves-op.js
var BeginSponsoringFutureReservesOp = class _BeginSponsoringFutureReservesOp extends XdrValue {
  sponsoredId;
  static schema = struct(
    "BeginSponsoringFutureReservesOp",
    {
      sponsoredId: PublicKey.schema
    }
  );
  constructor(input) {
    super();
    this.sponsoredId = input.sponsoredId;
  }
  toXdrObject() {
    return {
      sponsoredId: this.sponsoredId.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _BeginSponsoringFutureReservesOp({
      sponsoredId: PublicKey.fromXdrObject(wire.sponsoredId)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/revoke-sponsorship-type.js
var RevokeSponsorshipType = class _RevokeSponsorshipType extends EnumValue {
  static revokeSponsorshipLedgerEntry = new _RevokeSponsorshipType(
    "revokeSponsorshipLedgerEntry",
    0
  );
  static revokeSponsorshipSigner = new _RevokeSponsorshipType(
    "revokeSponsorshipSigner",
    1
  );
  static schema = withMemberPrefix(
    enumType("RevokeSponsorshipType", {
      revokeSponsorshipLedgerEntry: 0,
      revokeSponsorshipSigner: 1
    }),
    "revokeSponsorship"
  );
  static fromValue(value) {
    return enumFromValue(
      "RevokeSponsorshipType",
      _RevokeSponsorshipType.schema,
      _RevokeSponsorshipType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("RevokeSponsorshipType", _RevokeSponsorshipType, name);
  }
  static fromXdrObject(wire) {
    return _RevokeSponsorshipType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-entry-type.js
var LedgerEntryType = class _LedgerEntryType extends EnumValue {
  static account = new _LedgerEntryType("account", 0);
  static trustline = new _LedgerEntryType("trustline", 1);
  static offer = new _LedgerEntryType("offer", 2);
  static data = new _LedgerEntryType("data", 3);
  static claimableBalance = new _LedgerEntryType("claimableBalance", 4);
  static liquidityPool = new _LedgerEntryType("liquidityPool", 5);
  static contractData = new _LedgerEntryType("contractData", 6);
  static contractCode = new _LedgerEntryType("contractCode", 7);
  static configSetting = new _LedgerEntryType("configSetting", 8);
  static ttl = new _LedgerEntryType("ttl", 9);
  static schema = enumType("LedgerEntryType", {
    account: 0,
    trustline: 1,
    offer: 2,
    data: 3,
    claimableBalance: 4,
    liquidityPool: 5,
    contractData: 6,
    contractCode: 7,
    configSetting: 8,
    ttl: 9
  });
  static fromValue(value) {
    return enumFromValue(
      "LedgerEntryType",
      _LedgerEntryType.schema,
      _LedgerEntryType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("LedgerEntryType", _LedgerEntryType, name);
  }
  static fromXdrObject(wire) {
    return _LedgerEntryType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-key-account.js
var LedgerKeyAccount = class _LedgerKeyAccount extends XdrValue {
  accountId;
  static schema = struct(
    "LedgerKeyAccount",
    {
      accountId: PublicKey.schema
    }
  );
  constructor(input) {
    super();
    this.accountId = input.accountId;
  }
  toXdrObject() {
    return {
      accountId: this.accountId.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _LedgerKeyAccount({
      accountId: PublicKey.fromXdrObject(wire.accountId)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/pool-id.js
var PoolId = class _PoolId extends BytesValue {
  static byteLength = 32;
  static encoding = "hex";
  static schema = opaque(32, "PoolId");
  static fromXdrObject(wire) {
    return new _PoolId(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/trust-line-asset.js
var TrustLineAssetBase = class _TrustLineAssetBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _TrustLineAssetBase) {
      throw new TypeError(
        "new xdr.TrustLineAsset(...) is not supported: XDR unions are built from per-variant factories. Call xdr.TrustLineAsset.assetTypeNative() (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "TrustLineAsset",
    {
      switchOn: AssetType.schema,
      cases: [
        case_("assetTypeNative", 0, void_()),
        case_(
          "assetTypeCreditAlphanum4",
          1,
          field("alphaNum4", AlphaNum4.schema)
        ),
        case_(
          "assetTypeCreditAlphanum12",
          2,
          field("alphaNum12", AlphaNum12.schema)
        ),
        case_("assetTypePoolShare", 3, field("liquidityPoolId", PoolId.schema))
      ]
    }
  );
  static assetTypeNative() {
    return new TrustLineAssetNative();
  }
  static assetTypeCreditAlphanum4(alphaNum4) {
    return new TrustLineAssetCreditAlphanum4(alphaNum4);
  }
  static assetTypeCreditAlphanum12(alphaNum12) {
    return new TrustLineAssetCreditAlphanum12(alphaNum12);
  }
  static assetTypePoolShare(liquidityPoolId) {
    return new TrustLineAssetPoolShare(liquidityPoolId);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new TrustLineAssetNative();
      case 1:
        return new TrustLineAssetCreditAlphanum4(
          AlphaNum4.fromXdrObject(wire.alphaNum4)
        );
      case 2:
        return new TrustLineAssetCreditAlphanum12(
          AlphaNum12.fromXdrObject(wire.alphaNum12)
        );
      case 3:
        return new TrustLineAssetPoolShare(
          PoolId.fromXdrObject(wire.liquidityPoolId)
        );
    }
    throw new XdrError(
      `TrustLineAsset: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete TrustLineAsset variant.
   * Use this instead of `instanceof TrustLineAsset`: the exported `TrustLineAsset` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `TrustLineAsset.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _TrustLineAssetBase;
  }
};
var TrustLineAssetNative = class extends TrustLineAssetBase {
  type = "assetTypeNative";
  get value() {
    return null;
  }
  toXdrObject() {
    return { type: 0 };
  }
};
var TrustLineAssetCreditAlphanum4 = class extends TrustLineAssetBase {
  type = "assetTypeCreditAlphanum4";
  alphaNum4;
  constructor(alphaNum4) {
    super();
    this.alphaNum4 = alphaNum4;
  }
  get value() {
    return this.alphaNum4;
  }
  toXdrObject() {
    return { type: 1, alphaNum4: this.alphaNum4.toXdrObject() };
  }
};
var TrustLineAssetCreditAlphanum12 = class extends TrustLineAssetBase {
  type = "assetTypeCreditAlphanum12";
  alphaNum12;
  constructor(alphaNum12) {
    super();
    this.alphaNum12 = alphaNum12;
  }
  get value() {
    return this.alphaNum12;
  }
  toXdrObject() {
    return { type: 2, alphaNum12: this.alphaNum12.toXdrObject() };
  }
};
var TrustLineAssetPoolShare = class extends TrustLineAssetBase {
  type = "assetTypePoolShare";
  liquidityPoolId;
  constructor(liquidityPoolId) {
    super();
    this.liquidityPoolId = liquidityPoolId;
  }
  get value() {
    return this.liquidityPoolId;
  }
  toXdrObject() {
    return { type: 3, liquidityPoolId: this.liquidityPoolId.toXdrObject() };
  }
};
var TrustLineAsset = TrustLineAssetBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-key-trust-line.js
var LedgerKeyTrustLine = class _LedgerKeyTrustLine extends XdrValue {
  accountId;
  asset;
  static schema = struct(
    "LedgerKeyTrustLine",
    {
      accountId: PublicKey.schema,
      asset: TrustLineAsset.schema
    }
  );
  constructor(input) {
    super();
    this.accountId = input.accountId;
    this.asset = input.asset;
  }
  toXdrObject() {
    return {
      accountId: this.accountId.toXdrObject(),
      asset: this.asset.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _LedgerKeyTrustLine({
      accountId: PublicKey.fromXdrObject(wire.accountId),
      asset: TrustLineAsset.fromXdrObject(wire.asset)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-key-offer.js
var LedgerKeyOffer = class _LedgerKeyOffer extends XdrValue {
  sellerId;
  offerId;
  static schema = struct(
    "LedgerKeyOffer",
    {
      sellerId: PublicKey.schema,
      offerId: int64()
    }
  );
  constructor(input) {
    super();
    this.sellerId = input.sellerId;
    this.offerId = input.offerId;
  }
  toXdrObject() {
    return {
      sellerId: this.sellerId.toXdrObject(),
      offerId: this.offerId
    };
  }
  static fromXdrObject(wire) {
    return new _LedgerKeyOffer({
      sellerId: PublicKey.fromXdrObject(wire.sellerId),
      offerId: wire.offerId
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-key-data.js
var LedgerKeyData = class _LedgerKeyData extends XdrValue {
  accountId;
  dataName;
  static schema = struct("LedgerKeyData", {
    accountId: PublicKey.schema,
    dataName: xdrString(64)
  });
  constructor(input) {
    super();
    this.accountId = input.accountId;
    this.dataName = input.dataName instanceof XdrString ? input.dataName : new XdrString(input.dataName);
  }
  toXdrObject() {
    return {
      accountId: this.accountId.toXdrObject(),
      dataName: this.dataName
    };
  }
  static fromXdrObject(wire) {
    return new _LedgerKeyData({
      accountId: PublicKey.fromXdrObject(wire.accountId),
      dataName: wire.dataName
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-key-claimable-balance.js
var LedgerKeyClaimableBalance = class _LedgerKeyClaimableBalance extends XdrValue {
  balanceId;
  static schema = struct(
    "LedgerKeyClaimableBalance",
    {
      balanceId: ClaimableBalanceId.schema
    }
  );
  constructor(input) {
    super();
    this.balanceId = input.balanceId;
  }
  toXdrObject() {
    return {
      balanceId: this.balanceId.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _LedgerKeyClaimableBalance({
      balanceId: ClaimableBalanceId.fromXdrObject(wire.balanceId)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-key-liquidity-pool.js
var LedgerKeyLiquidityPool = class _LedgerKeyLiquidityPool extends XdrValue {
  liquidityPoolId;
  static schema = struct(
    "LedgerKeyLiquidityPool",
    {
      liquidityPoolId: PoolId.schema
    }
  );
  constructor(input) {
    super();
    this.liquidityPoolId = input.liquidityPoolId;
  }
  toXdrObject() {
    return {
      liquidityPoolId: this.liquidityPoolId.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _LedgerKeyLiquidityPool({
      liquidityPoolId: PoolId.fromXdrObject(wire.liquidityPoolId)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/sc-address-type.js
var ScAddressType = class _ScAddressType extends EnumValue {
  static scAddressTypeAccount = new _ScAddressType(
    "scAddressTypeAccount",
    0
  );
  static scAddressTypeContract = new _ScAddressType(
    "scAddressTypeContract",
    1
  );
  static scAddressTypeMuxedAccount = new _ScAddressType(
    "scAddressTypeMuxedAccount",
    2
  );
  static scAddressTypeClaimableBalance = new _ScAddressType(
    "scAddressTypeClaimableBalance",
    3
  );
  static scAddressTypeLiquidityPool = new _ScAddressType(
    "scAddressTypeLiquidityPool",
    4
  );
  static scAddressTypeMuxedContract = new _ScAddressType(
    "scAddressTypeMuxedContract",
    5
  );
  static schema = withMemberPrefix(
    enumType("ScAddressType", {
      scAddressTypeAccount: 0,
      scAddressTypeContract: 1,
      scAddressTypeMuxedAccount: 2,
      scAddressTypeClaimableBalance: 3,
      scAddressTypeLiquidityPool: 4,
      scAddressTypeMuxedContract: 5
    }),
    "scAddressType"
  );
  static fromValue(value) {
    return enumFromValue(
      "ScAddressType",
      _ScAddressType.schema,
      _ScAddressType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("ScAddressType", _ScAddressType, name);
  }
  static fromXdrObject(wire) {
    return _ScAddressType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/contract-id.js
var ContractId = class _ContractId extends BytesValue {
  static byteLength = 32;
  static encoding = "hex";
  static schema = opaque(32, "ContractId");
  static fromXdrObject(wire) {
    return new _ContractId(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/muxed-ed25519-account.js
var MuxedEd25519Account = class _MuxedEd25519Account extends XdrValue {
  id;
  ed25519;
  static schema = struct(
    "MuxedEd25519Account",
    {
      id: uint64(),
      ed25519: Uint256Bytes.schema
    }
  );
  constructor(input) {
    super();
    this.id = input.id;
    this.ed25519 = input.ed25519 instanceof Uint256Bytes ? input.ed25519 : new Uint256Bytes(input.ed25519);
  }
  toXdrObject() {
    return {
      id: this.id,
      ed25519: this.ed25519.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _MuxedEd25519Account({
      id: wire.id,
      ed25519: Uint256Bytes.fromXdrObject(wire.ed25519)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/muxed-contract.js
var MuxedContract = class _MuxedContract extends XdrValue {
  id;
  contractId;
  static schema = struct("MuxedContract", {
    id: uint64(),
    contractId: ContractId.schema
  });
  constructor(input) {
    super();
    this.id = input.id;
    this.contractId = input.contractId;
  }
  toXdrObject() {
    return {
      id: this.id,
      contractId: this.contractId.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _MuxedContract({
      id: wire.id,
      contractId: ContractId.fromXdrObject(wire.contractId)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/sc-address.js
var ScAddressBase = class _ScAddressBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _ScAddressBase) {
      throw new TypeError(
        "new xdr.ScAddress(...) is not supported: XDR unions are built from per-variant factories. Call xdr.ScAddress.scAddressTypeAccount(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union("ScAddress", {
    switchOn: ScAddressType.schema,
    cases: [
      case_("scAddressTypeAccount", 0, field("accountId", PublicKey.schema)),
      case_("scAddressTypeContract", 1, field("contractId", ContractId.schema)),
      case_(
        "scAddressTypeMuxedAccount",
        2,
        field("muxedAccount", MuxedEd25519Account.schema)
      ),
      case_(
        "scAddressTypeClaimableBalance",
        3,
        field("claimableBalanceId", ClaimableBalanceId.schema)
      ),
      case_(
        "scAddressTypeLiquidityPool",
        4,
        field("liquidityPoolId", PoolId.schema)
      ),
      case_(
        "scAddressTypeMuxedContract",
        5,
        field("muxedContract", MuxedContract.schema)
      )
    ]
  });
  static scAddressTypeAccount(accountId) {
    return new ScAddressAccount(accountId);
  }
  static scAddressTypeContract(contractId) {
    return new ScAddressContract(contractId);
  }
  static scAddressTypeMuxedAccount(muxedAccount) {
    return new ScAddressMuxedAccount(muxedAccount);
  }
  static scAddressTypeClaimableBalance(claimableBalanceId) {
    return new ScAddressClaimableBalance(claimableBalanceId);
  }
  static scAddressTypeLiquidityPool(liquidityPoolId) {
    return new ScAddressLiquidityPool(liquidityPoolId);
  }
  static scAddressTypeMuxedContract(muxedContract) {
    return new ScAddressMuxedContract(muxedContract);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new ScAddressAccount(PublicKey.fromXdrObject(wire.accountId));
      case 1:
        return new ScAddressContract(ContractId.fromXdrObject(wire.contractId));
      case 2:
        return new ScAddressMuxedAccount(
          MuxedEd25519Account.fromXdrObject(wire.muxedAccount)
        );
      case 3:
        return new ScAddressClaimableBalance(
          ClaimableBalanceId.fromXdrObject(wire.claimableBalanceId)
        );
      case 4:
        return new ScAddressLiquidityPool(
          PoolId.fromXdrObject(wire.liquidityPoolId)
        );
      case 5:
        return new ScAddressMuxedContract(
          MuxedContract.fromXdrObject(wire.muxedContract)
        );
    }
    throw new XdrError(
      `ScAddress: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete ScAddress variant.
   * Use this instead of `instanceof ScAddress`: the exported `ScAddress` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `ScAddress.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _ScAddressBase;
  }
};
var ScAddressAccount = class extends ScAddressBase {
  type = "scAddressTypeAccount";
  accountId;
  constructor(accountId) {
    super();
    this.accountId = accountId;
  }
  get value() {
    return this.accountId;
  }
  toXdrObject() {
    return { type: 0, accountId: this.accountId.toXdrObject() };
  }
};
var ScAddressContract = class extends ScAddressBase {
  type = "scAddressTypeContract";
  contractId;
  constructor(contractId) {
    super();
    this.contractId = contractId;
  }
  get value() {
    return this.contractId;
  }
  toXdrObject() {
    return { type: 1, contractId: this.contractId.toXdrObject() };
  }
};
var ScAddressMuxedAccount = class extends ScAddressBase {
  type = "scAddressTypeMuxedAccount";
  muxedAccount;
  constructor(muxedAccount) {
    super();
    this.muxedAccount = muxedAccount;
  }
  get value() {
    return this.muxedAccount;
  }
  toXdrObject() {
    return { type: 2, muxedAccount: this.muxedAccount.toXdrObject() };
  }
};
var ScAddressClaimableBalance = class extends ScAddressBase {
  type = "scAddressTypeClaimableBalance";
  claimableBalanceId;
  constructor(claimableBalanceId) {
    super();
    this.claimableBalanceId = claimableBalanceId;
  }
  get value() {
    return this.claimableBalanceId;
  }
  toXdrObject() {
    return {
      type: 3,
      claimableBalanceId: this.claimableBalanceId.toXdrObject()
    };
  }
};
var ScAddressLiquidityPool = class extends ScAddressBase {
  type = "scAddressTypeLiquidityPool";
  liquidityPoolId;
  constructor(liquidityPoolId) {
    super();
    this.liquidityPoolId = liquidityPoolId;
  }
  get value() {
    return this.liquidityPoolId;
  }
  toXdrObject() {
    return { type: 4, liquidityPoolId: this.liquidityPoolId.toXdrObject() };
  }
};
var ScAddressMuxedContract = class extends ScAddressBase {
  type = "scAddressTypeMuxedContract";
  muxedContract;
  constructor(muxedContract) {
    super();
    this.muxedContract = muxedContract;
  }
  get value() {
    return this.muxedContract;
  }
  toXdrObject() {
    return { type: 5, muxedContract: this.muxedContract.toXdrObject() };
  }
};
var ScAddress = ScAddressBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/contract-executable-type.js
var ContractExecutableType = class _ContractExecutableType extends EnumValue {
  static contractExecutableWasm = new _ContractExecutableType(
    "contractExecutableWasm",
    0
  );
  static contractExecutableStellarAsset = new _ContractExecutableType(
    "contractExecutableStellarAsset",
    1
  );
  static contractExecutableExternalRef = new _ContractExecutableType(
    "contractExecutableExternalRef",
    2
  );
  static schema = withMemberPrefix(
    enumType("ContractExecutableType", {
      contractExecutableWasm: 0,
      contractExecutableStellarAsset: 1,
      contractExecutableExternalRef: 2
    }),
    "contractExecutable"
  );
  static fromValue(value) {
    return enumFromValue(
      "ContractExecutableType",
      _ContractExecutableType.schema,
      _ContractExecutableType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("ContractExecutableType", _ContractExecutableType, name);
  }
  static fromXdrObject(wire) {
    return _ContractExecutableType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/contract-executable-external-ref.js
var ContractExecutableExternalRef = class _ContractExecutableExternalRef extends XdrValue {
  executableOwner;
  tag;
  static schema = struct(
    "ContractExecutableExternalRef",
    {
      executableOwner: ScAddress.schema,
      tag: xdrString(UNBOUNDED_MAX_LENGTH)
    }
  );
  constructor(input) {
    super();
    this.executableOwner = input.executableOwner;
    this.tag = input.tag instanceof XdrString ? input.tag : new XdrString(input.tag);
  }
  toXdrObject() {
    return {
      executableOwner: this.executableOwner.toXdrObject(),
      tag: this.tag
    };
  }
  static fromXdrObject(wire) {
    return new _ContractExecutableExternalRef({
      executableOwner: ScAddress.fromXdrObject(wire.executableOwner),
      tag: wire.tag
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/contract-executable.js
var ContractExecutableBase = class _ContractExecutableBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _ContractExecutableBase) {
      throw new TypeError(
        "new xdr.ContractExecutable(...) is not supported: XDR unions are built from per-variant factories. Call xdr.ContractExecutable.contractExecutableWasm(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "ContractExecutable",
    {
      switchOn: ContractExecutableType.schema,
      cases: [
        case_("contractExecutableWasm", 0, field("wasmHash", Hash.schema)),
        case_("contractExecutableStellarAsset", 1, void_()),
        case_(
          "contractExecutableExternalRef",
          2,
          field("externalRef", ContractExecutableExternalRef.schema)
        )
      ]
    }
  );
  static contractExecutableWasm(wasmHash) {
    return new ContractExecutableWasm(wasmHash);
  }
  static contractExecutableStellarAsset() {
    return new ContractExecutableStellarAsset();
  }
  static contractExecutableExternalRef(externalRef) {
    return new ContractExecutableExternalRefArm(externalRef);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new ContractExecutableWasm(Hash.fromXdrObject(wire.wasmHash));
      case 1:
        return new ContractExecutableStellarAsset();
      case 2:
        return new ContractExecutableExternalRefArm(
          ContractExecutableExternalRef.fromXdrObject(wire.externalRef)
        );
    }
    throw new XdrError(
      `ContractExecutable: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete ContractExecutable variant.
   * Use this instead of `instanceof ContractExecutable`: the exported `ContractExecutable` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `ContractExecutable.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _ContractExecutableBase;
  }
};
var ContractExecutableWasm = class extends ContractExecutableBase {
  type = "contractExecutableWasm";
  wasmHash;
  constructor(wasmHash) {
    super();
    this.wasmHash = wasmHash instanceof Hash ? wasmHash : new Hash(wasmHash);
  }
  get value() {
    return this.wasmHash;
  }
  toXdrObject() {
    return { type: 0, wasmHash: this.wasmHash.toXdrObject() };
  }
};
var ContractExecutableStellarAsset = class extends ContractExecutableBase {
  type = "contractExecutableStellarAsset";
  get value() {
    return null;
  }
  toXdrObject() {
    return { type: 1 };
  }
};
var ContractExecutableExternalRefArm = class extends ContractExecutableBase {
  type = "contractExecutableExternalRef";
  externalRef;
  constructor(externalRef) {
    super();
    this.externalRef = externalRef;
  }
  get value() {
    return this.externalRef;
  }
  toXdrObject() {
    return { type: 2, externalRef: this.externalRef.toXdrObject() };
  }
};
var ContractExecutable = ContractExecutableBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/sc-val-type.js
var ScValType = class _ScValType extends EnumValue {
  static scvBool = new _ScValType("scvBool", 0);
  static scvVoid = new _ScValType("scvVoid", 1);
  static scvError = new _ScValType("scvError", 2);
  static scvU32 = new _ScValType("scvU32", 3);
  static scvI32 = new _ScValType("scvI32", 4);
  static scvU64 = new _ScValType("scvU64", 5);
  static scvI64 = new _ScValType("scvI64", 6);
  static scvTimepoint = new _ScValType("scvTimepoint", 7);
  static scvDuration = new _ScValType("scvDuration", 8);
  static scvU128 = new _ScValType("scvU128", 9);
  static scvI128 = new _ScValType("scvI128", 10);
  static scvU256 = new _ScValType("scvU256", 11);
  static scvI256 = new _ScValType("scvI256", 12);
  static scvBytes = new _ScValType("scvBytes", 13);
  static scvString = new _ScValType("scvString", 14);
  static scvSymbol = new _ScValType("scvSymbol", 15);
  static scvVec = new _ScValType("scvVec", 16);
  static scvMap = new _ScValType("scvMap", 17);
  static scvAddress = new _ScValType("scvAddress", 18);
  static scvContractInstance = new _ScValType(
    "scvContractInstance",
    19
  );
  static scvLedgerKeyContractInstance = new _ScValType(
    "scvLedgerKeyContractInstance",
    20
  );
  static scvLedgerKeyNonce = new _ScValType("scvLedgerKeyNonce", 21);
  static scvExecutableTag = new _ScValType("scvExecutableTag", 22);
  static schema = withMemberPrefix(
    enumType("ScValType", {
      scvBool: 0,
      scvVoid: 1,
      scvError: 2,
      scvU32: 3,
      scvI32: 4,
      scvU64: 5,
      scvI64: 6,
      scvTimepoint: 7,
      scvDuration: 8,
      scvU128: 9,
      scvI128: 10,
      scvU256: 11,
      scvI256: 12,
      scvBytes: 13,
      scvString: 14,
      scvSymbol: 15,
      scvVec: 16,
      scvMap: 17,
      scvAddress: 18,
      scvContractInstance: 19,
      scvLedgerKeyContractInstance: 20,
      scvLedgerKeyNonce: 21,
      scvExecutableTag: 22
    }),
    "scv"
  );
  static fromValue(value) {
    return enumFromValue("ScValType", _ScValType.schema, _ScValType, value);
  }
  static fromName(name) {
    return enumFromName("ScValType", _ScValType, name);
  }
  static fromXdrObject(wire) {
    return _ScValType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/sc-error-type.js
var ScErrorType = class _ScErrorType extends EnumValue {
  static sceContract = new _ScErrorType("sceContract", 0);
  static sceWasmVm = new _ScErrorType("sceWasmVm", 1);
  static sceContext = new _ScErrorType("sceContext", 2);
  static sceStorage = new _ScErrorType("sceStorage", 3);
  static sceObject = new _ScErrorType("sceObject", 4);
  static sceCrypto = new _ScErrorType("sceCrypto", 5);
  static sceEvents = new _ScErrorType("sceEvents", 6);
  static sceBudget = new _ScErrorType("sceBudget", 7);
  static sceValue = new _ScErrorType("sceValue", 8);
  static sceAuth = new _ScErrorType("sceAuth", 9);
  static schema = withMemberPrefix(
    enumType("ScErrorType", {
      sceContract: 0,
      sceWasmVm: 1,
      sceContext: 2,
      sceStorage: 3,
      sceObject: 4,
      sceCrypto: 5,
      sceEvents: 6,
      sceBudget: 7,
      sceValue: 8,
      sceAuth: 9
    }),
    "sce"
  );
  static fromValue(value) {
    return enumFromValue("ScErrorType", _ScErrorType.schema, _ScErrorType, value);
  }
  static fromName(name) {
    return enumFromName("ScErrorType", _ScErrorType, name);
  }
  static fromXdrObject(wire) {
    return _ScErrorType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/sc-error-code.js
var ScErrorCode = class _ScErrorCode extends EnumValue {
  static scecArithDomain = new _ScErrorCode("scecArithDomain", 0);
  static scecIndexBounds = new _ScErrorCode("scecIndexBounds", 1);
  static scecInvalidInput = new _ScErrorCode("scecInvalidInput", 2);
  static scecMissingValue = new _ScErrorCode("scecMissingValue", 3);
  static scecExistingValue = new _ScErrorCode("scecExistingValue", 4);
  static scecExceededLimit = new _ScErrorCode("scecExceededLimit", 5);
  static scecInvalidAction = new _ScErrorCode("scecInvalidAction", 6);
  static scecInternalError = new _ScErrorCode("scecInternalError", 7);
  static scecUnexpectedType = new _ScErrorCode("scecUnexpectedType", 8);
  static scecUnexpectedSize = new _ScErrorCode("scecUnexpectedSize", 9);
  static schema = withMemberPrefix(
    enumType("ScErrorCode", {
      scecArithDomain: 0,
      scecIndexBounds: 1,
      scecInvalidInput: 2,
      scecMissingValue: 3,
      scecExistingValue: 4,
      scecExceededLimit: 5,
      scecInvalidAction: 6,
      scecInternalError: 7,
      scecUnexpectedType: 8,
      scecUnexpectedSize: 9
    }),
    "scec"
  );
  static fromValue(value) {
    return enumFromValue("ScErrorCode", _ScErrorCode.schema, _ScErrorCode, value);
  }
  static fromName(name) {
    return enumFromName("ScErrorCode", _ScErrorCode, name);
  }
  static fromXdrObject(wire) {
    return _ScErrorCode.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/sc-error.js
var ScErrorBase = class _ScErrorBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _ScErrorBase) {
      throw new TypeError(
        "new xdr.ScError(...) is not supported: XDR unions are built from per-variant factories. Call xdr.ScError.sceContract(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union("ScError", {
    switchOn: ScErrorType.schema,
    cases: [
      case_("sceContract", 0, field("contractCode", uint32())),
      case_("sceWasmVm", 1, field("code", ScErrorCode.schema)),
      case_("sceContext", 2, field("code", ScErrorCode.schema)),
      case_("sceStorage", 3, field("code", ScErrorCode.schema)),
      case_("sceObject", 4, field("code", ScErrorCode.schema)),
      case_("sceCrypto", 5, field("code", ScErrorCode.schema)),
      case_("sceEvents", 6, field("code", ScErrorCode.schema)),
      case_("sceBudget", 7, field("code", ScErrorCode.schema)),
      case_("sceValue", 8, field("code", ScErrorCode.schema)),
      case_("sceAuth", 9, field("code", ScErrorCode.schema))
    ]
  });
  static sceContract(contractCode) {
    return new ScErrorContract(contractCode);
  }
  static sceWasmVm(code) {
    return new ScErrorWasmVm(code);
  }
  static sceContext(code) {
    return new ScErrorContext(code);
  }
  static sceStorage(code) {
    return new ScErrorStorage(code);
  }
  static sceObject(code) {
    return new ScErrorObject(code);
  }
  static sceCrypto(code) {
    return new ScErrorCrypto(code);
  }
  static sceEvents(code) {
    return new ScErrorEvents(code);
  }
  static sceBudget(code) {
    return new ScErrorBudget(code);
  }
  static sceValue(code) {
    return new ScErrorValue(code);
  }
  static sceAuth(code) {
    return new ScErrorAuth(code);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new ScErrorContract(wire.contractCode);
      case 1:
        return new ScErrorWasmVm(ScErrorCode.fromXdrObject(wire.code));
      case 2:
        return new ScErrorContext(ScErrorCode.fromXdrObject(wire.code));
      case 3:
        return new ScErrorStorage(ScErrorCode.fromXdrObject(wire.code));
      case 4:
        return new ScErrorObject(ScErrorCode.fromXdrObject(wire.code));
      case 5:
        return new ScErrorCrypto(ScErrorCode.fromXdrObject(wire.code));
      case 6:
        return new ScErrorEvents(ScErrorCode.fromXdrObject(wire.code));
      case 7:
        return new ScErrorBudget(ScErrorCode.fromXdrObject(wire.code));
      case 8:
        return new ScErrorValue(ScErrorCode.fromXdrObject(wire.code));
      case 9:
        return new ScErrorAuth(ScErrorCode.fromXdrObject(wire.code));
    }
    throw new XdrError(
      `ScError: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete ScError variant.
   * Use this instead of `instanceof ScError`: the exported `ScError` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `ScError.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _ScErrorBase;
  }
};
var ScErrorContract = class extends ScErrorBase {
  type = "sceContract";
  contractCode;
  constructor(contractCode) {
    super();
    this.contractCode = contractCode;
  }
  get value() {
    return this.contractCode;
  }
  toXdrObject() {
    return { type: 0, contractCode: this.contractCode };
  }
};
var ScErrorWasmVm = class extends ScErrorBase {
  type = "sceWasmVm";
  code;
  constructor(code) {
    super();
    this.code = code;
  }
  get value() {
    return this.code;
  }
  toXdrObject() {
    return { type: 1, code: this.code.toXdrObject() };
  }
};
var ScErrorContext = class extends ScErrorBase {
  type = "sceContext";
  code;
  constructor(code) {
    super();
    this.code = code;
  }
  get value() {
    return this.code;
  }
  toXdrObject() {
    return { type: 2, code: this.code.toXdrObject() };
  }
};
var ScErrorStorage = class extends ScErrorBase {
  type = "sceStorage";
  code;
  constructor(code) {
    super();
    this.code = code;
  }
  get value() {
    return this.code;
  }
  toXdrObject() {
    return { type: 3, code: this.code.toXdrObject() };
  }
};
var ScErrorObject = class extends ScErrorBase {
  type = "sceObject";
  code;
  constructor(code) {
    super();
    this.code = code;
  }
  get value() {
    return this.code;
  }
  toXdrObject() {
    return { type: 4, code: this.code.toXdrObject() };
  }
};
var ScErrorCrypto = class extends ScErrorBase {
  type = "sceCrypto";
  code;
  constructor(code) {
    super();
    this.code = code;
  }
  get value() {
    return this.code;
  }
  toXdrObject() {
    return { type: 5, code: this.code.toXdrObject() };
  }
};
var ScErrorEvents = class extends ScErrorBase {
  type = "sceEvents";
  code;
  constructor(code) {
    super();
    this.code = code;
  }
  get value() {
    return this.code;
  }
  toXdrObject() {
    return { type: 6, code: this.code.toXdrObject() };
  }
};
var ScErrorBudget = class extends ScErrorBase {
  type = "sceBudget";
  code;
  constructor(code) {
    super();
    this.code = code;
  }
  get value() {
    return this.code;
  }
  toXdrObject() {
    return { type: 7, code: this.code.toXdrObject() };
  }
};
var ScErrorValue = class extends ScErrorBase {
  type = "sceValue";
  code;
  constructor(code) {
    super();
    this.code = code;
  }
  get value() {
    return this.code;
  }
  toXdrObject() {
    return { type: 8, code: this.code.toXdrObject() };
  }
};
var ScErrorAuth = class extends ScErrorBase {
  type = "sceAuth";
  code;
  constructor(code) {
    super();
    this.code = code;
  }
  get value() {
    return this.code;
  }
  toXdrObject() {
    return { type: 9, code: this.code.toXdrObject() };
  }
};
var ScError = ScErrorBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/uint128-parts.js
var Uint128Parts = class _Uint128Parts extends XdrValue {
  hi;
  lo;
  static schema = struct("Uint128Parts", {
    hi: uint64(),
    lo: uint64()
  });
  constructor(input) {
    super();
    this.hi = input.hi;
    this.lo = input.lo;
  }
  toXdrObject() {
    return {
      hi: this.hi,
      lo: this.lo
    };
  }
  static fromXdrObject(wire) {
    return new _Uint128Parts({
      hi: wire.hi,
      lo: wire.lo
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/int128-parts.js
var Int128Parts = class _Int128Parts extends XdrValue {
  hi;
  lo;
  static schema = struct("Int128Parts", {
    hi: int64(),
    lo: uint64()
  });
  constructor(input) {
    super();
    this.hi = input.hi;
    this.lo = input.lo;
  }
  toXdrObject() {
    return {
      hi: this.hi,
      lo: this.lo
    };
  }
  static fromXdrObject(wire) {
    return new _Int128Parts({
      hi: wire.hi,
      lo: wire.lo
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/uint256-parts.js
var Uint256Parts = class _Uint256Parts extends XdrValue {
  hiHi;
  hiLo;
  loHi;
  loLo;
  static schema = struct("Uint256Parts", {
    hiHi: uint64(),
    hiLo: uint64(),
    loHi: uint64(),
    loLo: uint64()
  });
  constructor(input) {
    super();
    this.hiHi = input.hiHi;
    this.hiLo = input.hiLo;
    this.loHi = input.loHi;
    this.loLo = input.loLo;
  }
  toXdrObject() {
    return {
      hiHi: this.hiHi,
      hiLo: this.hiLo,
      loHi: this.loHi,
      loLo: this.loLo
    };
  }
  static fromXdrObject(wire) {
    return new _Uint256Parts({
      hiHi: wire.hiHi,
      hiLo: wire.hiLo,
      loHi: wire.loHi,
      loLo: wire.loLo
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/int256-parts.js
var Int256Parts = class _Int256Parts extends XdrValue {
  hiHi;
  hiLo;
  loHi;
  loLo;
  static schema = struct("Int256Parts", {
    hiHi: int64(),
    hiLo: uint64(),
    loHi: uint64(),
    loLo: uint64()
  });
  constructor(input) {
    super();
    this.hiHi = input.hiHi;
    this.hiLo = input.hiLo;
    this.loHi = input.loHi;
    this.loLo = input.loLo;
  }
  toXdrObject() {
    return {
      hiHi: this.hiHi,
      hiLo: this.hiLo,
      loHi: this.loHi,
      loLo: this.loLo
    };
  }
  static fromXdrObject(wire) {
    return new _Int256Parts({
      hiHi: wire.hiHi,
      hiLo: wire.hiLo,
      loHi: wire.loHi,
      loLo: wire.loLo
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/sc-bytes.js
var ScBytes = class _ScBytes extends BytesValue {
  static encoding = "hex";
  static schema = varOpaque(UNBOUNDED_MAX_LENGTH, "ScBytes");
  static fromXdrObject(wire) {
    return new _ScBytes(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/sc-nonce-key.js
var ScNonceKey = class _ScNonceKey extends XdrValue {
  nonce;
  static schema = struct("ScNonceKey", {
    nonce: int64()
  });
  constructor(input) {
    super();
    this.nonce = input.nonce;
  }
  toXdrObject() {
    return {
      nonce: this.nonce
    };
  }
  static fromXdrObject(wire) {
    return new _ScNonceKey({
      nonce: wire.nonce
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/sc-val.js
var ScContractInstance = class _ScContractInstance extends XdrValue {
  executable;
  storage;
  static schema = struct(
    "ScContractInstance",
    {
      executable: ContractExecutable.schema,
      storage: option(
        array(
          lazy(() => ScMapEntry.schema),
          UNBOUNDED_MAX_LENGTH
        )
      )
    }
  );
  constructor(input) {
    super();
    this.executable = input.executable;
    this.storage = input.storage;
  }
  toXdrObject() {
    return {
      executable: this.executable.toXdrObject(),
      storage: this.storage === null ? null : this.storage.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _ScContractInstance({
      executable: ContractExecutable.fromXdrObject(wire.executable),
      storage: wire.storage === null ? null : wire.storage.map((w) => ScMapEntry.fromXdrObject(w))
    });
  }
};
var ScMapEntry = class _ScMapEntry extends XdrValue {
  key;
  val;
  static schema = struct("ScMapEntry", {
    key: lazy(() => ScVal.schema),
    val: lazy(() => ScVal.schema)
  });
  constructor(input) {
    super();
    this.key = input.key;
    this.val = input.val;
  }
  toXdrObject() {
    return {
      key: this.key.toXdrObject(),
      val: this.val.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _ScMapEntry({
      key: ScVal.fromXdrObject(wire.key),
      val: ScVal.fromXdrObject(wire.val)
    });
  }
};
var ScValBase = class _ScValBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _ScValBase) {
      throw new TypeError(
        "new xdr.ScVal(...) is not supported: XDR unions are built from per-variant factories. Call xdr.ScVal.scvBool(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union("ScVal", {
    switchOn: ScValType.schema,
    cases: [
      case_("scvBool", 0, field("b", bool())),
      case_("scvVoid", 1, void_()),
      case_("scvError", 2, field("error", ScError.schema)),
      case_("scvU32", 3, field("u32", uint32())),
      case_("scvI32", 4, field("i32", int32())),
      case_("scvU64", 5, field("u64", uint64())),
      case_("scvI64", 6, field("i64", int64())),
      case_("scvTimepoint", 7, field("timepoint", uint64())),
      case_("scvDuration", 8, field("duration", uint64())),
      case_("scvU128", 9, field("u128", Uint128Parts.schema)),
      case_("scvI128", 10, field("i128", Int128Parts.schema)),
      case_("scvU256", 11, field("u256", Uint256Parts.schema)),
      case_("scvI256", 12, field("i256", Int256Parts.schema)),
      case_("scvBytes", 13, field("bytes", ScBytes.schema)),
      case_("scvString", 14, field("str", xdrString(UNBOUNDED_MAX_LENGTH))),
      case_("scvSymbol", 15, field("sym", xdrString(32))),
      case_(
        "scvVec",
        16,
        field(
          "vec",
          option(
            array(
              lazy(() => ScVal.schema),
              UNBOUNDED_MAX_LENGTH
            )
          )
        )
      ),
      case_(
        "scvMap",
        17,
        field(
          "map",
          option(
            array(
              lazy(() => ScMapEntry.schema),
              UNBOUNDED_MAX_LENGTH
            )
          )
        )
      ),
      case_("scvAddress", 18, field("address", ScAddress.schema)),
      case_(
        "scvContractInstance",
        19,
        field(
          "instance",
          lazy(() => ScContractInstance.schema)
        )
      ),
      case_("scvLedgerKeyContractInstance", 20, void_()),
      case_("scvLedgerKeyNonce", 21, field("nonceKey", ScNonceKey.schema)),
      case_(
        "scvExecutableTag",
        22,
        field("executableTag", xdrString(UNBOUNDED_MAX_LENGTH))
      )
    ]
  });
  static scvBool(b) {
    return new ScValBool(b);
  }
  static scvVoid() {
    return new ScValVoid();
  }
  static scvError(error) {
    return new ScValError(error);
  }
  static scvU32(u32) {
    return new ScValU32(u32);
  }
  static scvI32(i32) {
    return new ScValI32(i32);
  }
  static scvU64(u64) {
    return new ScValU64(u64);
  }
  static scvI64(i64) {
    return new ScValI64(i64);
  }
  static scvTimepoint(timepoint) {
    return new ScValTimepoint(timepoint);
  }
  static scvDuration(duration) {
    return new ScValDuration(duration);
  }
  static scvU128(u128) {
    return new ScValU128(u128);
  }
  static scvI128(i128) {
    return new ScValI128(i128);
  }
  static scvU256(u256) {
    return new ScValU256(u256);
  }
  static scvI256(i256) {
    return new ScValI256(i256);
  }
  static scvBytes(bytes) {
    return new ScValBytes(bytes);
  }
  static scvString(str) {
    return new ScValString(str);
  }
  static scvSymbol(sym) {
    return new ScValSymbol(sym);
  }
  static scvVec(vec) {
    return new ScValVec(vec);
  }
  static scvMap(map) {
    return new ScValMap(map);
  }
  static scvAddress(address) {
    return new ScValAddress(address);
  }
  static scvContractInstance(instance) {
    return new ScValContractInstance(instance);
  }
  static scvLedgerKeyContractInstance() {
    return new ScValLedgerKeyContractInstance();
  }
  static scvLedgerKeyNonce(nonceKey) {
    return new ScValLedgerKeyNonce(nonceKey);
  }
  static scvExecutableTag(executableTag) {
    return new ScValExecutableTag(executableTag);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new ScValBool(wire.b);
      case 1:
        return new ScValVoid();
      case 2:
        return new ScValError(ScError.fromXdrObject(wire.error));
      case 3:
        return new ScValU32(wire.u32);
      case 4:
        return new ScValI32(wire.i32);
      case 5:
        return new ScValU64(wire.u64);
      case 6:
        return new ScValI64(wire.i64);
      case 7:
        return new ScValTimepoint(wire.timepoint);
      case 8:
        return new ScValDuration(wire.duration);
      case 9:
        return new ScValU128(Uint128Parts.fromXdrObject(wire.u128));
      case 10:
        return new ScValI128(Int128Parts.fromXdrObject(wire.i128));
      case 11:
        return new ScValU256(Uint256Parts.fromXdrObject(wire.u256));
      case 12:
        return new ScValI256(Int256Parts.fromXdrObject(wire.i256));
      case 13:
        return new ScValBytes(ScBytes.fromXdrObject(wire.bytes));
      case 14:
        return new ScValString(wire.str);
      case 15:
        return new ScValSymbol(wire.sym);
      case 16:
        return new ScValVec(
          wire.vec === null ? null : wire.vec.map((w) => ScVal.fromXdrObject(w))
        );
      case 17:
        return new ScValMap(
          wire.map === null ? null : wire.map.map((w) => ScMapEntry.fromXdrObject(w))
        );
      case 18:
        return new ScValAddress(ScAddress.fromXdrObject(wire.address));
      case 19:
        return new ScValContractInstance(
          ScContractInstance.fromXdrObject(wire.instance)
        );
      case 20:
        return new ScValLedgerKeyContractInstance();
      case 21:
        return new ScValLedgerKeyNonce(ScNonceKey.fromXdrObject(wire.nonceKey));
      case 22:
        return new ScValExecutableTag(wire.executableTag);
    }
    throw new XdrError(
      `ScVal: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete ScVal variant.
   * Use this instead of `instanceof ScVal`: the exported `ScVal` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `ScVal.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _ScValBase;
  }
};
var ScValBool = class extends ScValBase {
  type = "scvBool";
  b;
  constructor(b) {
    super();
    this.b = b;
  }
  get value() {
    return this.b;
  }
  toXdrObject() {
    return { type: 0, b: this.b };
  }
};
var ScValVoid = class extends ScValBase {
  type = "scvVoid";
  get value() {
    return null;
  }
  toXdrObject() {
    return { type: 1 };
  }
};
var ScValError = class extends ScValBase {
  type = "scvError";
  error;
  constructor(error) {
    super();
    this.error = error;
  }
  get value() {
    return this.error;
  }
  toXdrObject() {
    return { type: 2, error: this.error.toXdrObject() };
  }
};
var ScValU32 = class extends ScValBase {
  type = "scvU32";
  u32;
  constructor(u32) {
    super();
    this.u32 = u32;
  }
  get value() {
    return this.u32;
  }
  toXdrObject() {
    return { type: 3, u32: this.u32 };
  }
};
var ScValI32 = class extends ScValBase {
  type = "scvI32";
  i32;
  constructor(i32) {
    super();
    this.i32 = i32;
  }
  get value() {
    return this.i32;
  }
  toXdrObject() {
    return { type: 4, i32: this.i32 };
  }
};
var ScValU64 = class extends ScValBase {
  type = "scvU64";
  u64;
  constructor(u64) {
    super();
    this.u64 = u64;
  }
  get value() {
    return this.u64;
  }
  toXdrObject() {
    return { type: 5, u64: this.u64 };
  }
};
var ScValI64 = class extends ScValBase {
  type = "scvI64";
  i64;
  constructor(i64) {
    super();
    this.i64 = i64;
  }
  get value() {
    return this.i64;
  }
  toXdrObject() {
    return { type: 6, i64: this.i64 };
  }
};
var ScValTimepoint = class extends ScValBase {
  type = "scvTimepoint";
  timepoint;
  constructor(timepoint) {
    super();
    this.timepoint = timepoint;
  }
  get value() {
    return this.timepoint;
  }
  toXdrObject() {
    return { type: 7, timepoint: this.timepoint };
  }
};
var ScValDuration = class extends ScValBase {
  type = "scvDuration";
  duration;
  constructor(duration) {
    super();
    this.duration = duration;
  }
  get value() {
    return this.duration;
  }
  toXdrObject() {
    return { type: 8, duration: this.duration };
  }
};
var ScValU128 = class extends ScValBase {
  type = "scvU128";
  u128;
  constructor(u128) {
    super();
    this.u128 = u128;
  }
  get value() {
    return this.u128;
  }
  toXdrObject() {
    return { type: 9, u128: this.u128.toXdrObject() };
  }
};
var ScValI128 = class extends ScValBase {
  type = "scvI128";
  i128;
  constructor(i128) {
    super();
    this.i128 = i128;
  }
  get value() {
    return this.i128;
  }
  toXdrObject() {
    return { type: 10, i128: this.i128.toXdrObject() };
  }
};
var ScValU256 = class extends ScValBase {
  type = "scvU256";
  u256;
  constructor(u256) {
    super();
    this.u256 = u256;
  }
  get value() {
    return this.u256;
  }
  toXdrObject() {
    return { type: 11, u256: this.u256.toXdrObject() };
  }
};
var ScValI256 = class extends ScValBase {
  type = "scvI256";
  i256;
  constructor(i256) {
    super();
    this.i256 = i256;
  }
  get value() {
    return this.i256;
  }
  toXdrObject() {
    return { type: 12, i256: this.i256.toXdrObject() };
  }
};
var ScValBytes = class extends ScValBase {
  type = "scvBytes";
  bytes;
  constructor(bytes) {
    super();
    this.bytes = bytes instanceof ScBytes ? bytes : new ScBytes(bytes);
  }
  get value() {
    return this.bytes;
  }
  toXdrObject() {
    return { type: 13, bytes: this.bytes.toXdrObject() };
  }
};
var ScValString = class extends ScValBase {
  type = "scvString";
  str;
  constructor(str) {
    super();
    this.str = str instanceof XdrString ? str : new XdrString(str);
  }
  /**
   * Decodes `str` leniently: invalid bytes become U+FFFD, so a
   * value rebuilt from this string can differ on the wire. Use
   * `str` to keep the bytes.
   */
  get value() {
    return this.str.toString();
  }
  toXdrObject() {
    return { type: 14, str: this.str };
  }
};
var ScValSymbol = class extends ScValBase {
  type = "scvSymbol";
  sym;
  constructor(sym) {
    super();
    this.sym = sym instanceof XdrString ? sym : new XdrString(sym);
  }
  /**
   * Decodes `sym` leniently: invalid bytes become U+FFFD, so a
   * value rebuilt from this string can differ on the wire. Use
   * `sym` to keep the bytes.
   */
  get value() {
    return this.sym.toString();
  }
  toXdrObject() {
    return { type: 15, sym: this.sym };
  }
};
var ScValVec = class extends ScValBase {
  type = "scvVec";
  vec;
  constructor(vec) {
    super();
    this.vec = vec;
  }
  get value() {
    return this.vec;
  }
  toXdrObject() {
    return {
      type: 16,
      vec: this.vec === null ? null : this.vec.map((v) => v.toXdrObject())
    };
  }
};
var ScValMap = class extends ScValBase {
  type = "scvMap";
  map;
  constructor(map) {
    super();
    this.map = map;
  }
  get value() {
    return this.map;
  }
  toXdrObject() {
    return {
      type: 17,
      map: this.map === null ? null : this.map.map((v) => v.toXdrObject())
    };
  }
};
var ScValAddress = class extends ScValBase {
  type = "scvAddress";
  address;
  constructor(address) {
    super();
    this.address = address;
  }
  get value() {
    return this.address;
  }
  toXdrObject() {
    return { type: 18, address: this.address.toXdrObject() };
  }
};
var ScValContractInstance = class extends ScValBase {
  type = "scvContractInstance";
  instance;
  constructor(instance) {
    super();
    this.instance = instance;
  }
  get value() {
    return this.instance;
  }
  toXdrObject() {
    return { type: 19, instance: this.instance.toXdrObject() };
  }
};
var ScValLedgerKeyContractInstance = class extends ScValBase {
  type = "scvLedgerKeyContractInstance";
  get value() {
    return null;
  }
  toXdrObject() {
    return { type: 20 };
  }
};
var ScValLedgerKeyNonce = class extends ScValBase {
  type = "scvLedgerKeyNonce";
  nonceKey;
  constructor(nonceKey) {
    super();
    this.nonceKey = nonceKey;
  }
  get value() {
    return this.nonceKey;
  }
  toXdrObject() {
    return { type: 21, nonceKey: this.nonceKey.toXdrObject() };
  }
};
var ScValExecutableTag = class extends ScValBase {
  type = "scvExecutableTag";
  executableTag;
  constructor(executableTag) {
    super();
    this.executableTag = executableTag instanceof XdrString ? executableTag : new XdrString(executableTag);
  }
  /**
   * Decodes `executableTag` leniently: invalid bytes become U+FFFD, so a
   * value rebuilt from this string can differ on the wire. Use
   * `executableTag` to keep the bytes.
   */
  get value() {
    return this.executableTag.toString();
  }
  toXdrObject() {
    return { type: 22, executableTag: this.executableTag };
  }
};
var ScVal = ScValBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/contract-data-durability.js
var ContractDataDurability = class _ContractDataDurability extends EnumValue {
  static temporary = new _ContractDataDurability("temporary", 0);
  static persistent = new _ContractDataDurability("persistent", 1);
  static schema = enumType("ContractDataDurability", {
    temporary: 0,
    persistent: 1
  });
  static fromValue(value) {
    return enumFromValue(
      "ContractDataDurability",
      _ContractDataDurability.schema,
      _ContractDataDurability,
      value
    );
  }
  static fromName(name) {
    return enumFromName("ContractDataDurability", _ContractDataDurability, name);
  }
  static fromXdrObject(wire) {
    return _ContractDataDurability.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-key-contract-data.js
var LedgerKeyContractData = class _LedgerKeyContractData extends XdrValue {
  contract;
  key;
  durability;
  static schema = struct(
    "LedgerKeyContractData",
    {
      contract: ScAddress.schema,
      key: ScVal.schema,
      durability: ContractDataDurability.schema
    }
  );
  constructor(input) {
    super();
    this.contract = input.contract;
    this.key = input.key;
    this.durability = input.durability;
  }
  toXdrObject() {
    return {
      contract: this.contract.toXdrObject(),
      key: this.key.toXdrObject(),
      durability: this.durability.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _LedgerKeyContractData({
      contract: ScAddress.fromXdrObject(wire.contract),
      key: ScVal.fromXdrObject(wire.key),
      durability: ContractDataDurability.fromXdrObject(wire.durability)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-key-contract-code.js
var LedgerKeyContractCode = class _LedgerKeyContractCode extends XdrValue {
  hash;
  static schema = struct(
    "LedgerKeyContractCode",
    {
      hash: Hash.schema
    }
  );
  constructor(input) {
    super();
    this.hash = input.hash instanceof Hash ? input.hash : new Hash(input.hash);
  }
  toXdrObject() {
    return {
      hash: this.hash.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _LedgerKeyContractCode({
      hash: Hash.fromXdrObject(wire.hash)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/config-setting-id.js
var ConfigSettingId = class _ConfigSettingId extends EnumValue {
  static configSettingContractMaxSizeBytes = new _ConfigSettingId(
    "configSettingContractMaxSizeBytes",
    0
  );
  static configSettingContractComputeV0 = new _ConfigSettingId(
    "configSettingContractComputeV0",
    1
  );
  static configSettingContractLedgerCostV0 = new _ConfigSettingId(
    "configSettingContractLedgerCostV0",
    2
  );
  static configSettingContractHistoricalDataV0 = new _ConfigSettingId(
    "configSettingContractHistoricalDataV0",
    3
  );
  static configSettingContractEventsV0 = new _ConfigSettingId(
    "configSettingContractEventsV0",
    4
  );
  static configSettingContractBandwidthV0 = new _ConfigSettingId(
    "configSettingContractBandwidthV0",
    5
  );
  static configSettingContractCostParamsCpuInstructions = new _ConfigSettingId("configSettingContractCostParamsCpuInstructions", 6);
  static configSettingContractCostParamsMemoryBytes = new _ConfigSettingId("configSettingContractCostParamsMemoryBytes", 7);
  static configSettingContractDataKeySizeBytes = new _ConfigSettingId(
    "configSettingContractDataKeySizeBytes",
    8
  );
  static configSettingContractDataEntrySizeBytes = new _ConfigSettingId(
    "configSettingContractDataEntrySizeBytes",
    9
  );
  static configSettingStateArchival = new _ConfigSettingId(
    "configSettingStateArchival",
    10
  );
  static configSettingContractExecutionLanes = new _ConfigSettingId(
    "configSettingContractExecutionLanes",
    11
  );
  static configSettingLiveSorobanStateSizeWindow = new _ConfigSettingId(
    "configSettingLiveSorobanStateSizeWindow",
    12
  );
  static configSettingEvictionIterator = new _ConfigSettingId(
    "configSettingEvictionIterator",
    13
  );
  static configSettingContractParallelComputeV0 = new _ConfigSettingId(
    "configSettingContractParallelComputeV0",
    14
  );
  static configSettingContractLedgerCostExtV0 = new _ConfigSettingId(
    "configSettingContractLedgerCostExtV0",
    15
  );
  static configSettingScpTiming = new _ConfigSettingId(
    "configSettingScpTiming",
    16
  );
  static configSettingFrozenLedgerKeys = new _ConfigSettingId(
    "configSettingFrozenLedgerKeys",
    17
  );
  static configSettingFrozenLedgerKeysDelta = new _ConfigSettingId(
    "configSettingFrozenLedgerKeysDelta",
    18
  );
  static configSettingFreezeBypassTxs = new _ConfigSettingId(
    "configSettingFreezeBypassTxs",
    19
  );
  static configSettingFreezeBypassTxsDelta = new _ConfigSettingId(
    "configSettingFreezeBypassTxsDelta",
    20
  );
  static schema = withMemberPrefix(
    enumType("ConfigSettingId", {
      configSettingContractMaxSizeBytes: 0,
      configSettingContractComputeV0: 1,
      configSettingContractLedgerCostV0: 2,
      configSettingContractHistoricalDataV0: 3,
      configSettingContractEventsV0: 4,
      configSettingContractBandwidthV0: 5,
      configSettingContractCostParamsCpuInstructions: 6,
      configSettingContractCostParamsMemoryBytes: 7,
      configSettingContractDataKeySizeBytes: 8,
      configSettingContractDataEntrySizeBytes: 9,
      configSettingStateArchival: 10,
      configSettingContractExecutionLanes: 11,
      configSettingLiveSorobanStateSizeWindow: 12,
      configSettingEvictionIterator: 13,
      configSettingContractParallelComputeV0: 14,
      configSettingContractLedgerCostExtV0: 15,
      configSettingScpTiming: 16,
      configSettingFrozenLedgerKeys: 17,
      configSettingFrozenLedgerKeysDelta: 18,
      configSettingFreezeBypassTxs: 19,
      configSettingFreezeBypassTxsDelta: 20
    }),
    "configSetting"
  );
  static fromValue(value) {
    return enumFromValue(
      "ConfigSettingId",
      _ConfigSettingId.schema,
      _ConfigSettingId,
      value
    );
  }
  static fromName(name) {
    return enumFromName("ConfigSettingId", _ConfigSettingId, name);
  }
  static fromXdrObject(wire) {
    return _ConfigSettingId.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-key-config-setting.js
var LedgerKeyConfigSetting = class _LedgerKeyConfigSetting extends XdrValue {
  configSettingId;
  static schema = struct(
    "LedgerKeyConfigSetting",
    {
      configSettingId: ConfigSettingId.schema
    }
  );
  constructor(input) {
    super();
    this.configSettingId = input.configSettingId;
  }
  toXdrObject() {
    return {
      configSettingId: this.configSettingId.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _LedgerKeyConfigSetting({
      configSettingId: ConfigSettingId.fromXdrObject(wire.configSettingId)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-key-ttl.js
var LedgerKeyTtl = class _LedgerKeyTtl extends XdrValue {
  keyHash;
  static schema = struct("LedgerKeyTtl", {
    keyHash: Hash.schema
  });
  constructor(input) {
    super();
    this.keyHash = input.keyHash instanceof Hash ? input.keyHash : new Hash(input.keyHash);
  }
  toXdrObject() {
    return {
      keyHash: this.keyHash.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _LedgerKeyTtl({
      keyHash: Hash.fromXdrObject(wire.keyHash)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-key.js
var LedgerKeyBase = class _LedgerKeyBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _LedgerKeyBase) {
      throw new TypeError(
        "new xdr.LedgerKey(...) is not supported: XDR unions are built from per-variant factories. Call xdr.LedgerKey.account(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union("LedgerKey", {
    switchOn: LedgerEntryType.schema,
    cases: [
      case_("account", 0, field("account", LedgerKeyAccount.schema)),
      case_("trustline", 1, field("trustLine", LedgerKeyTrustLine.schema)),
      case_("offer", 2, field("offer", LedgerKeyOffer.schema)),
      case_("data", 3, field("data", LedgerKeyData.schema)),
      case_(
        "claimableBalance",
        4,
        field("claimableBalance", LedgerKeyClaimableBalance.schema)
      ),
      case_(
        "liquidityPool",
        5,
        field("liquidityPool", LedgerKeyLiquidityPool.schema)
      ),
      case_(
        "contractData",
        6,
        field("contractData", LedgerKeyContractData.schema)
      ),
      case_(
        "contractCode",
        7,
        field("contractCode", LedgerKeyContractCode.schema)
      ),
      case_(
        "configSetting",
        8,
        field("configSetting", LedgerKeyConfigSetting.schema)
      ),
      case_("ttl", 9, field("ttl", LedgerKeyTtl.schema))
    ]
  });
  static account(account) {
    return new LedgerKeyAccountArm(account);
  }
  static trustline(trustLine) {
    return new LedgerKeyTrustline(trustLine);
  }
  static offer(offer) {
    return new LedgerKeyOfferArm(offer);
  }
  static data(data) {
    return new LedgerKeyDataArm(data);
  }
  static claimableBalance(claimableBalance) {
    return new LedgerKeyClaimableBalanceArm(claimableBalance);
  }
  static liquidityPool(liquidityPool) {
    return new LedgerKeyLiquidityPoolArm(liquidityPool);
  }
  static contractData(contractData) {
    return new LedgerKeyContractDataArm(contractData);
  }
  static contractCode(contractCode) {
    return new LedgerKeyContractCodeArm(contractCode);
  }
  static configSetting(configSetting) {
    return new LedgerKeyConfigSettingArm(configSetting);
  }
  static ttl(ttl) {
    return new LedgerKeyTtlArm(ttl);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new LedgerKeyAccountArm(
          LedgerKeyAccount.fromXdrObject(wire.account)
        );
      case 1:
        return new LedgerKeyTrustline(
          LedgerKeyTrustLine.fromXdrObject(wire.trustLine)
        );
      case 2:
        return new LedgerKeyOfferArm(LedgerKeyOffer.fromXdrObject(wire.offer));
      case 3:
        return new LedgerKeyDataArm(LedgerKeyData.fromXdrObject(wire.data));
      case 4:
        return new LedgerKeyClaimableBalanceArm(
          LedgerKeyClaimableBalance.fromXdrObject(wire.claimableBalance)
        );
      case 5:
        return new LedgerKeyLiquidityPoolArm(
          LedgerKeyLiquidityPool.fromXdrObject(wire.liquidityPool)
        );
      case 6:
        return new LedgerKeyContractDataArm(
          LedgerKeyContractData.fromXdrObject(wire.contractData)
        );
      case 7:
        return new LedgerKeyContractCodeArm(
          LedgerKeyContractCode.fromXdrObject(wire.contractCode)
        );
      case 8:
        return new LedgerKeyConfigSettingArm(
          LedgerKeyConfigSetting.fromXdrObject(wire.configSetting)
        );
      case 9:
        return new LedgerKeyTtlArm(LedgerKeyTtl.fromXdrObject(wire.ttl));
    }
    throw new XdrError(
      `LedgerKey: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete LedgerKey variant.
   * Use this instead of `instanceof LedgerKey`: the exported `LedgerKey` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `LedgerKey.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _LedgerKeyBase;
  }
};
var LedgerKeyAccountArm = class extends LedgerKeyBase {
  type = "account";
  account;
  constructor(account) {
    super();
    this.account = account;
  }
  get value() {
    return this.account;
  }
  toXdrObject() {
    return { type: 0, account: this.account.toXdrObject() };
  }
};
var LedgerKeyTrustline = class extends LedgerKeyBase {
  type = "trustline";
  trustLine;
  constructor(trustLine) {
    super();
    this.trustLine = trustLine;
  }
  get value() {
    return this.trustLine;
  }
  toXdrObject() {
    return { type: 1, trustLine: this.trustLine.toXdrObject() };
  }
};
var LedgerKeyOfferArm = class extends LedgerKeyBase {
  type = "offer";
  offer;
  constructor(offer) {
    super();
    this.offer = offer;
  }
  get value() {
    return this.offer;
  }
  toXdrObject() {
    return { type: 2, offer: this.offer.toXdrObject() };
  }
};
var LedgerKeyDataArm = class extends LedgerKeyBase {
  type = "data";
  data;
  constructor(data) {
    super();
    this.data = data;
  }
  get value() {
    return this.data;
  }
  toXdrObject() {
    return { type: 3, data: this.data.toXdrObject() };
  }
};
var LedgerKeyClaimableBalanceArm = class extends LedgerKeyBase {
  type = "claimableBalance";
  claimableBalance;
  constructor(claimableBalance) {
    super();
    this.claimableBalance = claimableBalance;
  }
  get value() {
    return this.claimableBalance;
  }
  toXdrObject() {
    return { type: 4, claimableBalance: this.claimableBalance.toXdrObject() };
  }
};
var LedgerKeyLiquidityPoolArm = class extends LedgerKeyBase {
  type = "liquidityPool";
  liquidityPool;
  constructor(liquidityPool) {
    super();
    this.liquidityPool = liquidityPool;
  }
  get value() {
    return this.liquidityPool;
  }
  toXdrObject() {
    return { type: 5, liquidityPool: this.liquidityPool.toXdrObject() };
  }
};
var LedgerKeyContractDataArm = class extends LedgerKeyBase {
  type = "contractData";
  contractData;
  constructor(contractData) {
    super();
    this.contractData = contractData;
  }
  get value() {
    return this.contractData;
  }
  toXdrObject() {
    return { type: 6, contractData: this.contractData.toXdrObject() };
  }
};
var LedgerKeyContractCodeArm = class extends LedgerKeyBase {
  type = "contractCode";
  contractCode;
  constructor(contractCode) {
    super();
    this.contractCode = contractCode;
  }
  get value() {
    return this.contractCode;
  }
  toXdrObject() {
    return { type: 7, contractCode: this.contractCode.toXdrObject() };
  }
};
var LedgerKeyConfigSettingArm = class extends LedgerKeyBase {
  type = "configSetting";
  configSetting;
  constructor(configSetting) {
    super();
    this.configSetting = configSetting;
  }
  get value() {
    return this.configSetting;
  }
  toXdrObject() {
    return { type: 8, configSetting: this.configSetting.toXdrObject() };
  }
};
var LedgerKeyTtlArm = class extends LedgerKeyBase {
  type = "ttl";
  ttl;
  constructor(ttl) {
    super();
    this.ttl = ttl;
  }
  get value() {
    return this.ttl;
  }
  toXdrObject() {
    return { type: 9, ttl: this.ttl.toXdrObject() };
  }
};
var LedgerKey = LedgerKeyBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/revoke-sponsorship-op-signer.js
var RevokeSponsorshipOpSigner = class _RevokeSponsorshipOpSigner extends XdrValue {
  accountId;
  signerKey;
  static schema = struct(
    "RevokeSponsorshipOpSigner",
    {
      accountId: PublicKey.schema,
      signerKey: SignerKey$1.schema
    }
  );
  constructor(input) {
    super();
    this.accountId = input.accountId;
    this.signerKey = input.signerKey;
  }
  toXdrObject() {
    return {
      accountId: this.accountId.toXdrObject(),
      signerKey: this.signerKey.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _RevokeSponsorshipOpSigner({
      accountId: PublicKey.fromXdrObject(wire.accountId),
      signerKey: SignerKey$1.fromXdrObject(wire.signerKey)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/revoke-sponsorship-op.js
var RevokeSponsorshipOpBase = class _RevokeSponsorshipOpBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _RevokeSponsorshipOpBase) {
      throw new TypeError(
        "new xdr.RevokeSponsorshipOp(...) is not supported: XDR unions are built from per-variant factories. Call xdr.RevokeSponsorshipOp.revokeSponsorshipLedgerEntry(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "RevokeSponsorshipOp",
    {
      switchOn: RevokeSponsorshipType.schema,
      cases: [
        case_(
          "revokeSponsorshipLedgerEntry",
          0,
          field("ledgerKey", LedgerKey.schema)
        ),
        case_(
          "revokeSponsorshipSigner",
          1,
          field("signer", RevokeSponsorshipOpSigner.schema)
        )
      ]
    }
  );
  static revokeSponsorshipLedgerEntry(ledgerKey) {
    return new RevokeSponsorshipOpLedgerEntry(ledgerKey);
  }
  static revokeSponsorshipSigner(signer) {
    return new RevokeSponsorshipOpSignerArm(signer);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new RevokeSponsorshipOpLedgerEntry(
          LedgerKey.fromXdrObject(wire.ledgerKey)
        );
      case 1:
        return new RevokeSponsorshipOpSignerArm(
          RevokeSponsorshipOpSigner.fromXdrObject(wire.signer)
        );
    }
    throw new XdrError(
      `RevokeSponsorshipOp: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete RevokeSponsorshipOp variant.
   * Use this instead of `instanceof RevokeSponsorshipOp`: the exported `RevokeSponsorshipOp` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `RevokeSponsorshipOp.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _RevokeSponsorshipOpBase;
  }
};
var RevokeSponsorshipOpLedgerEntry = class extends RevokeSponsorshipOpBase {
  type = "revokeSponsorshipLedgerEntry";
  ledgerKey;
  constructor(ledgerKey) {
    super();
    this.ledgerKey = ledgerKey;
  }
  get value() {
    return this.ledgerKey;
  }
  toXdrObject() {
    return { type: 0, ledgerKey: this.ledgerKey.toXdrObject() };
  }
};
var RevokeSponsorshipOpSignerArm = class extends RevokeSponsorshipOpBase {
  type = "revokeSponsorshipSigner";
  signer;
  constructor(signer) {
    super();
    this.signer = signer;
  }
  get value() {
    return this.signer;
  }
  toXdrObject() {
    return { type: 1, signer: this.signer.toXdrObject() };
  }
};
var RevokeSponsorshipOp = RevokeSponsorshipOpBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/clawback-op.js
var ClawbackOp = class _ClawbackOp extends XdrValue {
  asset;
  from;
  amount;
  static schema = struct("ClawbackOp", {
    asset: Asset$1.schema,
    from: MuxedAccount.schema,
    amount: int64()
  });
  constructor(input) {
    super();
    this.asset = input.asset;
    this.from = input.from;
    this.amount = input.amount;
  }
  toXdrObject() {
    return {
      asset: this.asset.toXdrObject(),
      from: this.from.toXdrObject(),
      amount: this.amount
    };
  }
  static fromXdrObject(wire) {
    return new _ClawbackOp({
      asset: Asset$1.fromXdrObject(wire.asset),
      from: MuxedAccount.fromXdrObject(wire.from),
      amount: wire.amount
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/clawback-claimable-balance-op.js
var ClawbackClaimableBalanceOp = class _ClawbackClaimableBalanceOp extends XdrValue {
  balanceId;
  static schema = struct(
    "ClawbackClaimableBalanceOp",
    {
      balanceId: ClaimableBalanceId.schema
    }
  );
  constructor(input) {
    super();
    this.balanceId = input.balanceId;
  }
  toXdrObject() {
    return {
      balanceId: this.balanceId.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _ClawbackClaimableBalanceOp({
      balanceId: ClaimableBalanceId.fromXdrObject(wire.balanceId)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/set-trust-line-flags-op.js
var SetTrustLineFlagsOp = class _SetTrustLineFlagsOp extends XdrValue {
  trustor;
  asset;
  clearFlags;
  setFlags;
  static schema = struct(
    "SetTrustLineFlagsOp",
    {
      trustor: PublicKey.schema,
      asset: Asset$1.schema,
      clearFlags: uint32(),
      setFlags: uint32()
    }
  );
  constructor(input) {
    super();
    this.trustor = input.trustor;
    this.asset = input.asset;
    this.clearFlags = input.clearFlags;
    this.setFlags = input.setFlags;
  }
  toXdrObject() {
    return {
      trustor: this.trustor.toXdrObject(),
      asset: this.asset.toXdrObject(),
      clearFlags: this.clearFlags,
      setFlags: this.setFlags
    };
  }
  static fromXdrObject(wire) {
    return new _SetTrustLineFlagsOp({
      trustor: PublicKey.fromXdrObject(wire.trustor),
      asset: Asset$1.fromXdrObject(wire.asset),
      clearFlags: wire.clearFlags,
      setFlags: wire.setFlags
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/liquidity-pool-deposit-op.js
var LiquidityPoolDepositOp = class _LiquidityPoolDepositOp extends XdrValue {
  liquidityPoolId;
  maxAmountA;
  maxAmountB;
  minPrice;
  maxPrice;
  static schema = struct(
    "LiquidityPoolDepositOp",
    {
      liquidityPoolId: PoolId.schema,
      maxAmountA: int64(),
      maxAmountB: int64(),
      minPrice: Price.schema,
      maxPrice: Price.schema
    }
  );
  constructor(input) {
    super();
    this.liquidityPoolId = input.liquidityPoolId;
    this.maxAmountA = input.maxAmountA;
    this.maxAmountB = input.maxAmountB;
    this.minPrice = input.minPrice;
    this.maxPrice = input.maxPrice;
  }
  toXdrObject() {
    return {
      liquidityPoolId: this.liquidityPoolId.toXdrObject(),
      maxAmountA: this.maxAmountA,
      maxAmountB: this.maxAmountB,
      minPrice: this.minPrice.toXdrObject(),
      maxPrice: this.maxPrice.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _LiquidityPoolDepositOp({
      liquidityPoolId: PoolId.fromXdrObject(wire.liquidityPoolId),
      maxAmountA: wire.maxAmountA,
      maxAmountB: wire.maxAmountB,
      minPrice: Price.fromXdrObject(wire.minPrice),
      maxPrice: Price.fromXdrObject(wire.maxPrice)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/liquidity-pool-withdraw-op.js
var LiquidityPoolWithdrawOp = class _LiquidityPoolWithdrawOp extends XdrValue {
  liquidityPoolId;
  amount;
  minAmountA;
  minAmountB;
  static schema = struct(
    "LiquidityPoolWithdrawOp",
    {
      liquidityPoolId: PoolId.schema,
      amount: int64(),
      minAmountA: int64(),
      minAmountB: int64()
    }
  );
  constructor(input) {
    super();
    this.liquidityPoolId = input.liquidityPoolId;
    this.amount = input.amount;
    this.minAmountA = input.minAmountA;
    this.minAmountB = input.minAmountB;
  }
  toXdrObject() {
    return {
      liquidityPoolId: this.liquidityPoolId.toXdrObject(),
      amount: this.amount,
      minAmountA: this.minAmountA,
      minAmountB: this.minAmountB
    };
  }
  static fromXdrObject(wire) {
    return new _LiquidityPoolWithdrawOp({
      liquidityPoolId: PoolId.fromXdrObject(wire.liquidityPoolId),
      amount: wire.amount,
      minAmountA: wire.minAmountA,
      minAmountB: wire.minAmountB
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/host-function-type.js
var HostFunctionType = class _HostFunctionType extends EnumValue {
  static hostFunctionTypeInvokeContract = new _HostFunctionType(
    "hostFunctionTypeInvokeContract",
    0
  );
  static hostFunctionTypeCreateContract = new _HostFunctionType(
    "hostFunctionTypeCreateContract",
    1
  );
  static hostFunctionTypeUploadContractWasm = new _HostFunctionType(
    "hostFunctionTypeUploadContractWasm",
    2
  );
  static hostFunctionTypeCreateContractV2 = new _HostFunctionType(
    "hostFunctionTypeCreateContractV2",
    3
  );
  static schema = withMemberPrefix(
    enumType("HostFunctionType", {
      hostFunctionTypeInvokeContract: 0,
      hostFunctionTypeCreateContract: 1,
      hostFunctionTypeUploadContractWasm: 2,
      hostFunctionTypeCreateContractV2: 3
    }),
    "hostFunctionType"
  );
  static fromValue(value) {
    return enumFromValue(
      "HostFunctionType",
      _HostFunctionType.schema,
      _HostFunctionType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("HostFunctionType", _HostFunctionType, name);
  }
  static fromXdrObject(wire) {
    return _HostFunctionType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/invoke-contract-args.js
var InvokeContractArgs = class _InvokeContractArgs extends XdrValue {
  contractAddress;
  functionName;
  args;
  static schema = struct(
    "InvokeContractArgs",
    {
      contractAddress: ScAddress.schema,
      functionName: xdrString(32),
      args: array(ScVal.schema, UNBOUNDED_MAX_LENGTH)
    }
  );
  constructor(input) {
    super();
    this.contractAddress = input.contractAddress;
    this.functionName = input.functionName instanceof XdrString ? input.functionName : new XdrString(input.functionName);
    this.args = input.args;
  }
  toXdrObject() {
    return {
      contractAddress: this.contractAddress.toXdrObject(),
      functionName: this.functionName,
      args: this.args.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _InvokeContractArgs({
      contractAddress: ScAddress.fromXdrObject(wire.contractAddress),
      functionName: wire.functionName,
      args: wire.args.map((w) => ScVal.fromXdrObject(w))
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/contract-id-preimage-type.js
var ContractIdPreimageType = class _ContractIdPreimageType extends EnumValue {
  static contractIdPreimageFromAddress = new _ContractIdPreimageType(
    "contractIdPreimageFromAddress",
    0
  );
  static contractIdPreimageFromAsset = new _ContractIdPreimageType(
    "contractIdPreimageFromAsset",
    1
  );
  static schema = withMemberPrefix(
    enumType("ContractIdPreimageType", {
      contractIdPreimageFromAddress: 0,
      contractIdPreimageFromAsset: 1
    }),
    "contractIdPreimageFrom"
  );
  static fromValue(value) {
    return enumFromValue(
      "ContractIdPreimageType",
      _ContractIdPreimageType.schema,
      _ContractIdPreimageType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("ContractIdPreimageType", _ContractIdPreimageType, name);
  }
  static fromXdrObject(wire) {
    return _ContractIdPreimageType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/contract-id-preimage-from-address.js
var ContractIdPreimageFromAddress = class _ContractIdPreimageFromAddress extends XdrValue {
  address;
  salt;
  static schema = struct(
    "ContractIdPreimageFromAddress",
    {
      address: ScAddress.schema,
      salt: Uint256Bytes.schema
    }
  );
  constructor(input) {
    super();
    this.address = input.address;
    this.salt = input.salt instanceof Uint256Bytes ? input.salt : new Uint256Bytes(input.salt);
  }
  toXdrObject() {
    return {
      address: this.address.toXdrObject(),
      salt: this.salt.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _ContractIdPreimageFromAddress({
      address: ScAddress.fromXdrObject(wire.address),
      salt: Uint256Bytes.fromXdrObject(wire.salt)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/contract-id-preimage.js
var ContractIdPreimageBase = class _ContractIdPreimageBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _ContractIdPreimageBase) {
      throw new TypeError(
        "new xdr.ContractIdPreimage(...) is not supported: XDR unions are built from per-variant factories. Call xdr.ContractIdPreimage.contractIdPreimageFromAddress(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "ContractIdPreimage",
    {
      switchOn: ContractIdPreimageType.schema,
      cases: [
        case_(
          "contractIdPreimageFromAddress",
          0,
          field("fromAddress", ContractIdPreimageFromAddress.schema)
        ),
        case_(
          "contractIdPreimageFromAsset",
          1,
          field("fromAsset", Asset$1.schema)
        )
      ]
    }
  );
  static contractIdPreimageFromAddress(fromAddress) {
    return new ContractIdPreimageAddress(fromAddress);
  }
  static contractIdPreimageFromAsset(fromAsset) {
    return new ContractIdPreimageAsset(fromAsset);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new ContractIdPreimageAddress(
          ContractIdPreimageFromAddress.fromXdrObject(wire.fromAddress)
        );
      case 1:
        return new ContractIdPreimageAsset(Asset$1.fromXdrObject(wire.fromAsset));
    }
    throw new XdrError(
      `ContractIdPreimage: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete ContractIdPreimage variant.
   * Use this instead of `instanceof ContractIdPreimage`: the exported `ContractIdPreimage` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `ContractIdPreimage.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _ContractIdPreimageBase;
  }
};
var ContractIdPreimageAddress = class extends ContractIdPreimageBase {
  type = "contractIdPreimageFromAddress";
  fromAddress;
  constructor(fromAddress) {
    super();
    this.fromAddress = fromAddress;
  }
  get value() {
    return this.fromAddress;
  }
  toXdrObject() {
    return { type: 0, fromAddress: this.fromAddress.toXdrObject() };
  }
};
var ContractIdPreimageAsset = class extends ContractIdPreimageBase {
  type = "contractIdPreimageFromAsset";
  fromAsset;
  constructor(fromAsset) {
    super();
    this.fromAsset = fromAsset;
  }
  get value() {
    return this.fromAsset;
  }
  toXdrObject() {
    return { type: 1, fromAsset: this.fromAsset.toXdrObject() };
  }
};
var ContractIdPreimage = ContractIdPreimageBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/create-contract-args.js
var CreateContractArgs = class _CreateContractArgs extends XdrValue {
  contractIdPreimage;
  executable;
  static schema = struct(
    "CreateContractArgs",
    {
      contractIdPreimage: ContractIdPreimage.schema,
      executable: ContractExecutable.schema
    }
  );
  constructor(input) {
    super();
    this.contractIdPreimage = input.contractIdPreimage;
    this.executable = input.executable;
  }
  toXdrObject() {
    return {
      contractIdPreimage: this.contractIdPreimage.toXdrObject(),
      executable: this.executable.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _CreateContractArgs({
      contractIdPreimage: ContractIdPreimage.fromXdrObject(
        wire.contractIdPreimage
      ),
      executable: ContractExecutable.fromXdrObject(wire.executable)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/create-contract-args-v2.js
var CreateContractArgsV2 = class _CreateContractArgsV2 extends XdrValue {
  contractIdPreimage;
  executable;
  constructorArgs;
  static schema = struct(
    "CreateContractArgsV2",
    {
      contractIdPreimage: ContractIdPreimage.schema,
      executable: ContractExecutable.schema,
      constructorArgs: array(ScVal.schema, UNBOUNDED_MAX_LENGTH)
    }
  );
  constructor(input) {
    super();
    this.contractIdPreimage = input.contractIdPreimage;
    this.executable = input.executable;
    this.constructorArgs = input.constructorArgs;
  }
  toXdrObject() {
    return {
      contractIdPreimage: this.contractIdPreimage.toXdrObject(),
      executable: this.executable.toXdrObject(),
      constructorArgs: this.constructorArgs.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _CreateContractArgsV2({
      contractIdPreimage: ContractIdPreimage.fromXdrObject(
        wire.contractIdPreimage
      ),
      executable: ContractExecutable.fromXdrObject(wire.executable),
      constructorArgs: wire.constructorArgs.map((w) => ScVal.fromXdrObject(w))
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/host-function.js
var HostFunctionBase = class _HostFunctionBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _HostFunctionBase) {
      throw new TypeError(
        "new xdr.HostFunction(...) is not supported: XDR unions are built from per-variant factories. Call xdr.HostFunction.hostFunctionTypeInvokeContract(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union("HostFunction", {
    switchOn: HostFunctionType.schema,
    cases: [
      case_(
        "hostFunctionTypeInvokeContract",
        0,
        field("invokeContract", InvokeContractArgs.schema)
      ),
      case_(
        "hostFunctionTypeCreateContract",
        1,
        field("createContract", CreateContractArgs.schema)
      ),
      case_(
        "hostFunctionTypeUploadContractWasm",
        2,
        field("wasm", varOpaque(UNBOUNDED_MAX_LENGTH))
      ),
      case_(
        "hostFunctionTypeCreateContractV2",
        3,
        field("createContractV2", CreateContractArgsV2.schema)
      )
    ]
  });
  static hostFunctionTypeInvokeContract(invokeContract) {
    return new HostFunctionInvokeContract(invokeContract);
  }
  static hostFunctionTypeCreateContract(createContract) {
    return new HostFunctionCreateContract(createContract);
  }
  static hostFunctionTypeUploadContractWasm(wasm) {
    return new HostFunctionUploadContractWasm(wasm);
  }
  static hostFunctionTypeCreateContractV2(createContractV2) {
    return new HostFunctionCreateContractV2(createContractV2);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new HostFunctionInvokeContract(
          InvokeContractArgs.fromXdrObject(wire.invokeContract)
        );
      case 1:
        return new HostFunctionCreateContract(
          CreateContractArgs.fromXdrObject(wire.createContract)
        );
      case 2:
        return new HostFunctionUploadContractWasm(wire.wasm);
      case 3:
        return new HostFunctionCreateContractV2(
          CreateContractArgsV2.fromXdrObject(wire.createContractV2)
        );
    }
    throw new XdrError(
      `HostFunction: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete HostFunction variant.
   * Use this instead of `instanceof HostFunction`: the exported `HostFunction` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `HostFunction.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _HostFunctionBase;
  }
};
var HostFunctionInvokeContract = class extends HostFunctionBase {
  type = "hostFunctionTypeInvokeContract";
  invokeContract;
  constructor(invokeContract) {
    super();
    this.invokeContract = invokeContract;
  }
  get value() {
    return this.invokeContract;
  }
  toXdrObject() {
    return { type: 0, invokeContract: this.invokeContract.toXdrObject() };
  }
};
var HostFunctionCreateContract = class extends HostFunctionBase {
  type = "hostFunctionTypeCreateContract";
  createContract;
  constructor(createContract) {
    super();
    this.createContract = createContract;
  }
  get value() {
    return this.createContract;
  }
  toXdrObject() {
    return { type: 1, createContract: this.createContract.toXdrObject() };
  }
};
var HostFunctionUploadContractWasm = class extends HostFunctionBase {
  type = "hostFunctionTypeUploadContractWasm";
  wasm;
  constructor(wasm) {
    super();
    this.wasm = wasm;
  }
  get value() {
    return this.wasm;
  }
  toXdrObject() {
    return { type: 2, wasm: this.wasm };
  }
};
var HostFunctionCreateContractV2 = class extends HostFunctionBase {
  type = "hostFunctionTypeCreateContractV2";
  createContractV2;
  constructor(createContractV2) {
    super();
    this.createContractV2 = createContractV2;
  }
  get value() {
    return this.createContractV2;
  }
  toXdrObject() {
    return { type: 3, createContractV2: this.createContractV2.toXdrObject() };
  }
};
var HostFunction = HostFunctionBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/soroban-credentials-type.js
var SorobanCredentialsType = class _SorobanCredentialsType extends EnumValue {
  static sorobanCredentialsSourceAccount = new _SorobanCredentialsType(
    "sorobanCredentialsSourceAccount",
    0
  );
  static sorobanCredentialsAddress = new _SorobanCredentialsType(
    "sorobanCredentialsAddress",
    1
  );
  static sorobanCredentialsAddressV2 = new _SorobanCredentialsType(
    "sorobanCredentialsAddressV2",
    2
  );
  static sorobanCredentialsAddressWithDelegates = new _SorobanCredentialsType("sorobanCredentialsAddressWithDelegates", 3);
  static schema = withMemberPrefix(
    enumType("SorobanCredentialsType", {
      sorobanCredentialsSourceAccount: 0,
      sorobanCredentialsAddress: 1,
      sorobanCredentialsAddressV2: 2,
      sorobanCredentialsAddressWithDelegates: 3
    }),
    "sorobanCredentials"
  );
  static fromValue(value) {
    return enumFromValue(
      "SorobanCredentialsType",
      _SorobanCredentialsType.schema,
      _SorobanCredentialsType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("SorobanCredentialsType", _SorobanCredentialsType, name);
  }
  static fromXdrObject(wire) {
    return _SorobanCredentialsType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/soroban-address-credentials.js
var SorobanAddressCredentials = class _SorobanAddressCredentials extends XdrValue {
  address;
  nonce;
  signatureExpirationLedger;
  signature;
  static schema = struct(
    "SorobanAddressCredentials",
    {
      address: ScAddress.schema,
      nonce: int64(),
      signatureExpirationLedger: uint32(),
      signature: ScVal.schema
    }
  );
  constructor(input) {
    super();
    this.address = input.address;
    this.nonce = input.nonce;
    this.signatureExpirationLedger = input.signatureExpirationLedger;
    this.signature = input.signature;
  }
  toXdrObject() {
    return {
      address: this.address.toXdrObject(),
      nonce: this.nonce,
      signatureExpirationLedger: this.signatureExpirationLedger,
      signature: this.signature.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _SorobanAddressCredentials({
      address: ScAddress.fromXdrObject(wire.address),
      nonce: wire.nonce,
      signatureExpirationLedger: wire.signatureExpirationLedger,
      signature: ScVal.fromXdrObject(wire.signature)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/soroban-delegate-signature.js
var SorobanDelegateSignature = class _SorobanDelegateSignature extends XdrValue {
  address;
  signature;
  nestedDelegates;
  static schema = struct(
    "SorobanDelegateSignature",
    {
      address: ScAddress.schema,
      signature: ScVal.schema,
      nestedDelegates: array(
        lazy(() => _SorobanDelegateSignature.schema),
        UNBOUNDED_MAX_LENGTH
      )
    }
  );
  constructor(input) {
    super();
    this.address = input.address;
    this.signature = input.signature;
    this.nestedDelegates = input.nestedDelegates;
  }
  toXdrObject() {
    return {
      address: this.address.toXdrObject(),
      signature: this.signature.toXdrObject(),
      nestedDelegates: this.nestedDelegates.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _SorobanDelegateSignature({
      address: ScAddress.fromXdrObject(wire.address),
      signature: ScVal.fromXdrObject(wire.signature),
      nestedDelegates: wire.nestedDelegates.map(
        (w) => _SorobanDelegateSignature.fromXdrObject(w)
      )
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/soroban-address-credentials-with-delegates.js
var SorobanAddressCredentialsWithDelegates = class _SorobanAddressCredentialsWithDelegates extends XdrValue {
  addressCredentials;
  delegates;
  static schema = struct("SorobanAddressCredentialsWithDelegates", {
    addressCredentials: SorobanAddressCredentials.schema,
    delegates: array(SorobanDelegateSignature.schema, UNBOUNDED_MAX_LENGTH)
  });
  constructor(input) {
    super();
    this.addressCredentials = input.addressCredentials;
    this.delegates = input.delegates;
  }
  toXdrObject() {
    return {
      addressCredentials: this.addressCredentials.toXdrObject(),
      delegates: this.delegates.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _SorobanAddressCredentialsWithDelegates({
      addressCredentials: SorobanAddressCredentials.fromXdrObject(
        wire.addressCredentials
      ),
      delegates: wire.delegates.map(
        (w) => SorobanDelegateSignature.fromXdrObject(w)
      )
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/soroban-credentials.js
var SorobanCredentialsBase = class _SorobanCredentialsBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _SorobanCredentialsBase) {
      throw new TypeError(
        "new xdr.SorobanCredentials(...) is not supported: XDR unions are built from per-variant factories. Call xdr.SorobanCredentials.sorobanCredentialsSourceAccount() (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "SorobanCredentials",
    {
      switchOn: SorobanCredentialsType.schema,
      cases: [
        case_("sorobanCredentialsSourceAccount", 0, void_()),
        case_(
          "sorobanCredentialsAddress",
          1,
          field("address", SorobanAddressCredentials.schema)
        ),
        case_(
          "sorobanCredentialsAddressV2",
          2,
          field("addressV2", SorobanAddressCredentials.schema)
        ),
        case_(
          "sorobanCredentialsAddressWithDelegates",
          3,
          field(
            "addressWithDelegates",
            SorobanAddressCredentialsWithDelegates.schema
          )
        )
      ]
    }
  );
  static sorobanCredentialsSourceAccount() {
    return new SorobanCredentialsSourceAccount();
  }
  static sorobanCredentialsAddress(address) {
    return new SorobanCredentialsAddress(address);
  }
  static sorobanCredentialsAddressV2(addressV2) {
    return new SorobanCredentialsAddressV2(addressV2);
  }
  static sorobanCredentialsAddressWithDelegates(addressWithDelegates) {
    return new SorobanCredentialsAddressWithDelegates(addressWithDelegates);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new SorobanCredentialsSourceAccount();
      case 1:
        return new SorobanCredentialsAddress(
          SorobanAddressCredentials.fromXdrObject(wire.address)
        );
      case 2:
        return new SorobanCredentialsAddressV2(
          SorobanAddressCredentials.fromXdrObject(wire.addressV2)
        );
      case 3:
        return new SorobanCredentialsAddressWithDelegates(
          SorobanAddressCredentialsWithDelegates.fromXdrObject(
            wire.addressWithDelegates
          )
        );
    }
    throw new XdrError(
      `SorobanCredentials: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete SorobanCredentials variant.
   * Use this instead of `instanceof SorobanCredentials`: the exported `SorobanCredentials` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `SorobanCredentials.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _SorobanCredentialsBase;
  }
};
var SorobanCredentialsSourceAccount = class extends SorobanCredentialsBase {
  type = "sorobanCredentialsSourceAccount";
  get value() {
    return null;
  }
  toXdrObject() {
    return { type: 0 };
  }
};
var SorobanCredentialsAddress = class extends SorobanCredentialsBase {
  type = "sorobanCredentialsAddress";
  address;
  constructor(address) {
    super();
    this.address = address;
  }
  get value() {
    return this.address;
  }
  toXdrObject() {
    return { type: 1, address: this.address.toXdrObject() };
  }
};
var SorobanCredentialsAddressV2 = class extends SorobanCredentialsBase {
  type = "sorobanCredentialsAddressV2";
  addressV2;
  constructor(addressV2) {
    super();
    this.addressV2 = addressV2;
  }
  get value() {
    return this.addressV2;
  }
  toXdrObject() {
    return { type: 2, addressV2: this.addressV2.toXdrObject() };
  }
};
var SorobanCredentialsAddressWithDelegates = class extends SorobanCredentialsBase {
  type = "sorobanCredentialsAddressWithDelegates";
  addressWithDelegates;
  constructor(addressWithDelegates) {
    super();
    this.addressWithDelegates = addressWithDelegates;
  }
  get value() {
    return this.addressWithDelegates;
  }
  toXdrObject() {
    return {
      type: 3,
      addressWithDelegates: this.addressWithDelegates.toXdrObject()
    };
  }
};
var SorobanCredentials = SorobanCredentialsBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/soroban-authorized-function-type.js
var SorobanAuthorizedFunctionType = class _SorobanAuthorizedFunctionType extends EnumValue {
  static sorobanAuthorizedFunctionTypeContractFn = new _SorobanAuthorizedFunctionType(
    "sorobanAuthorizedFunctionTypeContractFn",
    0
  );
  static sorobanAuthorizedFunctionTypeCreateContractHostFn = new _SorobanAuthorizedFunctionType(
    "sorobanAuthorizedFunctionTypeCreateContractHostFn",
    1
  );
  static sorobanAuthorizedFunctionTypeCreateContractV2HostFn = new _SorobanAuthorizedFunctionType(
    "sorobanAuthorizedFunctionTypeCreateContractV2HostFn",
    2
  );
  static schema = withMemberPrefix(
    enumType("SorobanAuthorizedFunctionType", {
      sorobanAuthorizedFunctionTypeContractFn: 0,
      sorobanAuthorizedFunctionTypeCreateContractHostFn: 1,
      sorobanAuthorizedFunctionTypeCreateContractV2HostFn: 2
    }),
    "sorobanAuthorizedFunctionType"
  );
  static fromValue(value) {
    return enumFromValue(
      "SorobanAuthorizedFunctionType",
      _SorobanAuthorizedFunctionType.schema,
      _SorobanAuthorizedFunctionType,
      value
    );
  }
  static fromName(name) {
    return enumFromName(
      "SorobanAuthorizedFunctionType",
      _SorobanAuthorizedFunctionType,
      name
    );
  }
  static fromXdrObject(wire) {
    return _SorobanAuthorizedFunctionType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/soroban-authorized-function.js
var SorobanAuthorizedFunctionBase = class _SorobanAuthorizedFunctionBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _SorobanAuthorizedFunctionBase) {
      throw new TypeError(
        "new xdr.SorobanAuthorizedFunction(...) is not supported: XDR unions are built from per-variant factories. Call xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "SorobanAuthorizedFunction",
    {
      switchOn: SorobanAuthorizedFunctionType.schema,
      cases: [
        case_(
          "sorobanAuthorizedFunctionTypeContractFn",
          0,
          field("contractFn", InvokeContractArgs.schema)
        ),
        case_(
          "sorobanAuthorizedFunctionTypeCreateContractHostFn",
          1,
          field("createContractHostFn", CreateContractArgs.schema)
        ),
        case_(
          "sorobanAuthorizedFunctionTypeCreateContractV2HostFn",
          2,
          field("createContractV2HostFn", CreateContractArgsV2.schema)
        )
      ]
    }
  );
  static sorobanAuthorizedFunctionTypeContractFn(contractFn) {
    return new SorobanAuthorizedFunctionContractFn(contractFn);
  }
  static sorobanAuthorizedFunctionTypeCreateContractHostFn(createContractHostFn) {
    return new SorobanAuthorizedFunctionCreateContractHostFn(
      createContractHostFn
    );
  }
  static sorobanAuthorizedFunctionTypeCreateContractV2HostFn(createContractV2HostFn) {
    return new SorobanAuthorizedFunctionCreateContractV2HostFn(
      createContractV2HostFn
    );
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new SorobanAuthorizedFunctionContractFn(
          InvokeContractArgs.fromXdrObject(wire.contractFn)
        );
      case 1:
        return new SorobanAuthorizedFunctionCreateContractHostFn(
          CreateContractArgs.fromXdrObject(wire.createContractHostFn)
        );
      case 2:
        return new SorobanAuthorizedFunctionCreateContractV2HostFn(
          CreateContractArgsV2.fromXdrObject(wire.createContractV2HostFn)
        );
    }
    throw new XdrError(
      `SorobanAuthorizedFunction: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete SorobanAuthorizedFunction variant.
   * Use this instead of `instanceof SorobanAuthorizedFunction`: the exported `SorobanAuthorizedFunction` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `SorobanAuthorizedFunction.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _SorobanAuthorizedFunctionBase;
  }
};
var SorobanAuthorizedFunctionContractFn = class extends SorobanAuthorizedFunctionBase {
  type = "sorobanAuthorizedFunctionTypeContractFn";
  contractFn;
  constructor(contractFn) {
    super();
    this.contractFn = contractFn;
  }
  get value() {
    return this.contractFn;
  }
  toXdrObject() {
    return { type: 0, contractFn: this.contractFn.toXdrObject() };
  }
};
var SorobanAuthorizedFunctionCreateContractHostFn = class extends SorobanAuthorizedFunctionBase {
  type = "sorobanAuthorizedFunctionTypeCreateContractHostFn";
  createContractHostFn;
  constructor(createContractHostFn) {
    super();
    this.createContractHostFn = createContractHostFn;
  }
  get value() {
    return this.createContractHostFn;
  }
  toXdrObject() {
    return {
      type: 1,
      createContractHostFn: this.createContractHostFn.toXdrObject()
    };
  }
};
var SorobanAuthorizedFunctionCreateContractV2HostFn = class extends SorobanAuthorizedFunctionBase {
  type = "sorobanAuthorizedFunctionTypeCreateContractV2HostFn";
  createContractV2HostFn;
  constructor(createContractV2HostFn) {
    super();
    this.createContractV2HostFn = createContractV2HostFn;
  }
  get value() {
    return this.createContractV2HostFn;
  }
  toXdrObject() {
    return {
      type: 2,
      createContractV2HostFn: this.createContractV2HostFn.toXdrObject()
    };
  }
};
var SorobanAuthorizedFunction = SorobanAuthorizedFunctionBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/soroban-authorized-invocation.js
var SorobanAuthorizedInvocation = class _SorobanAuthorizedInvocation extends XdrValue {
  function;
  subInvocations;
  static schema = struct(
    "SorobanAuthorizedInvocation",
    {
      function: SorobanAuthorizedFunction.schema,
      subInvocations: array(
        lazy(() => _SorobanAuthorizedInvocation.schema),
        UNBOUNDED_MAX_LENGTH
      )
    }
  );
  constructor(input) {
    super();
    this.function = input.function;
    this.subInvocations = input.subInvocations;
  }
  toXdrObject() {
    return {
      function: this.function.toXdrObject(),
      subInvocations: this.subInvocations.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _SorobanAuthorizedInvocation({
      function: SorobanAuthorizedFunction.fromXdrObject(wire.function),
      subInvocations: wire.subInvocations.map(
        (w) => _SorobanAuthorizedInvocation.fromXdrObject(w)
      )
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/soroban-authorization-entry.js
var SorobanAuthorizationEntry = class _SorobanAuthorizationEntry extends XdrValue {
  credentials;
  rootInvocation;
  static schema = struct(
    "SorobanAuthorizationEntry",
    {
      credentials: SorobanCredentials.schema,
      rootInvocation: SorobanAuthorizedInvocation.schema
    }
  );
  constructor(input) {
    super();
    this.credentials = input.credentials;
    this.rootInvocation = input.rootInvocation;
  }
  toXdrObject() {
    return {
      credentials: this.credentials.toXdrObject(),
      rootInvocation: this.rootInvocation.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _SorobanAuthorizationEntry({
      credentials: SorobanCredentials.fromXdrObject(wire.credentials),
      rootInvocation: SorobanAuthorizedInvocation.fromXdrObject(
        wire.rootInvocation
      )
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/invoke-host-function-op.js
var InvokeHostFunctionOp = class _InvokeHostFunctionOp extends XdrValue {
  hostFunction;
  auth;
  static schema = struct(
    "InvokeHostFunctionOp",
    {
      hostFunction: HostFunction.schema,
      auth: array(SorobanAuthorizationEntry.schema, UNBOUNDED_MAX_LENGTH)
    }
  );
  constructor(input) {
    super();
    this.hostFunction = input.hostFunction;
    this.auth = input.auth;
  }
  toXdrObject() {
    return {
      hostFunction: this.hostFunction.toXdrObject(),
      auth: this.auth.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _InvokeHostFunctionOp({
      hostFunction: HostFunction.fromXdrObject(wire.hostFunction),
      auth: wire.auth.map((w) => SorobanAuthorizationEntry.fromXdrObject(w))
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/extend-footprint-ttl-op.js
var ExtendFootprintTtlOp = class _ExtendFootprintTtlOp extends XdrValue {
  ext;
  extendTo;
  static schema = struct(
    "ExtendFootprintTtlOp",
    {
      ext: ExtensionPoint.schema,
      extendTo: uint32()
    }
  );
  constructor(input) {
    super();
    this.ext = input.ext;
    this.extendTo = input.extendTo;
  }
  toXdrObject() {
    return {
      ext: this.ext.toXdrObject(),
      extendTo: this.extendTo
    };
  }
  static fromXdrObject(wire) {
    return new _ExtendFootprintTtlOp({
      ext: ExtensionPoint.fromXdrObject(wire.ext),
      extendTo: wire.extendTo
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/restore-footprint-op.js
var RestoreFootprintOp = class _RestoreFootprintOp extends XdrValue {
  ext;
  static schema = struct(
    "RestoreFootprintOp",
    {
      ext: ExtensionPoint.schema
    }
  );
  constructor(input) {
    super();
    this.ext = input.ext;
  }
  toXdrObject() {
    return {
      ext: this.ext.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _RestoreFootprintOp({
      ext: ExtensionPoint.fromXdrObject(wire.ext)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/operation-body.js
var OperationBodyBase = class _OperationBodyBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _OperationBodyBase) {
      throw new TypeError(
        "new xdr.OperationBody(...) is not supported: XDR unions are built from per-variant factories. Call xdr.OperationBody.createAccount(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union("OperationBody", {
    switchOn: OperationType.schema,
    cases: [
      case_(
        "createAccount",
        0,
        field("createAccountOp", CreateAccountOp.schema)
      ),
      case_("payment", 1, field("paymentOp", PaymentOp.schema)),
      case_(
        "pathPaymentStrictReceive",
        2,
        field("pathPaymentStrictReceiveOp", PathPaymentStrictReceiveOp.schema)
      ),
      case_(
        "manageSellOffer",
        3,
        field("manageSellOfferOp", ManageSellOfferOp.schema)
      ),
      case_(
        "createPassiveSellOffer",
        4,
        field("createPassiveSellOfferOp", CreatePassiveSellOfferOp.schema)
      ),
      case_("setOptions", 5, field("setOptionsOp", SetOptionsOp.schema)),
      case_("changeTrust", 6, field("changeTrustOp", ChangeTrustOp.schema)),
      case_("allowTrust", 7, field("allowTrustOp", AllowTrustOp.schema)),
      case_("accountMerge", 8, field("destination", MuxedAccount.schema)),
      case_("inflation", 9, void_()),
      case_("manageData", 10, field("manageDataOp", ManageDataOp.schema)),
      case_("bumpSequence", 11, field("bumpSequenceOp", BumpSequenceOp.schema)),
      case_(
        "manageBuyOffer",
        12,
        field("manageBuyOfferOp", ManageBuyOfferOp.schema)
      ),
      case_(
        "pathPaymentStrictSend",
        13,
        field("pathPaymentStrictSendOp", PathPaymentStrictSendOp.schema)
      ),
      case_(
        "createClaimableBalance",
        14,
        field("createClaimableBalanceOp", CreateClaimableBalanceOp.schema)
      ),
      case_(
        "claimClaimableBalance",
        15,
        field("claimClaimableBalanceOp", ClaimClaimableBalanceOp.schema)
      ),
      case_(
        "beginSponsoringFutureReserves",
        16,
        field(
          "beginSponsoringFutureReservesOp",
          BeginSponsoringFutureReservesOp.schema
        )
      ),
      case_("endSponsoringFutureReserves", 17, void_()),
      case_(
        "revokeSponsorship",
        18,
        field("revokeSponsorshipOp", RevokeSponsorshipOp.schema)
      ),
      case_("clawback", 19, field("clawbackOp", ClawbackOp.schema)),
      case_(
        "clawbackClaimableBalance",
        20,
        field("clawbackClaimableBalanceOp", ClawbackClaimableBalanceOp.schema)
      ),
      case_(
        "setTrustLineFlags",
        21,
        field("setTrustLineFlagsOp", SetTrustLineFlagsOp.schema)
      ),
      case_(
        "liquidityPoolDeposit",
        22,
        field("liquidityPoolDepositOp", LiquidityPoolDepositOp.schema)
      ),
      case_(
        "liquidityPoolWithdraw",
        23,
        field("liquidityPoolWithdrawOp", LiquidityPoolWithdrawOp.schema)
      ),
      case_(
        "invokeHostFunction",
        24,
        field("invokeHostFunctionOp", InvokeHostFunctionOp.schema)
      ),
      case_(
        "extendFootprintTtl",
        25,
        field("extendFootprintTtlOp", ExtendFootprintTtlOp.schema)
      ),
      case_(
        "restoreFootprint",
        26,
        field("restoreFootprintOp", RestoreFootprintOp.schema)
      )
    ]
  });
  static createAccount(createAccountOp) {
    return new OperationBodyCreateAccount(createAccountOp);
  }
  static payment(paymentOp) {
    return new OperationBodyPayment(paymentOp);
  }
  static pathPaymentStrictReceive(pathPaymentStrictReceiveOp) {
    return new OperationBodyPathPaymentStrictReceive(
      pathPaymentStrictReceiveOp
    );
  }
  static manageSellOffer(manageSellOfferOp) {
    return new OperationBodyManageSellOffer(manageSellOfferOp);
  }
  static createPassiveSellOffer(createPassiveSellOfferOp) {
    return new OperationBodyCreatePassiveSellOffer(createPassiveSellOfferOp);
  }
  static setOptions(setOptionsOp) {
    return new OperationBodySetOptions(setOptionsOp);
  }
  static changeTrust(changeTrustOp) {
    return new OperationBodyChangeTrust(changeTrustOp);
  }
  static allowTrust(allowTrustOp) {
    return new OperationBodyAllowTrust(allowTrustOp);
  }
  static accountMerge(destination) {
    return new OperationBodyAccountMerge(destination);
  }
  static inflation() {
    return new OperationBodyInflation();
  }
  static manageData(manageDataOp) {
    return new OperationBodyManageData(manageDataOp);
  }
  static bumpSequence(bumpSequenceOp) {
    return new OperationBodyBumpSequence(bumpSequenceOp);
  }
  static manageBuyOffer(manageBuyOfferOp) {
    return new OperationBodyManageBuyOffer(manageBuyOfferOp);
  }
  static pathPaymentStrictSend(pathPaymentStrictSendOp) {
    return new OperationBodyPathPaymentStrictSend(pathPaymentStrictSendOp);
  }
  static createClaimableBalance(createClaimableBalanceOp) {
    return new OperationBodyCreateClaimableBalance(createClaimableBalanceOp);
  }
  static claimClaimableBalance(claimClaimableBalanceOp) {
    return new OperationBodyClaimClaimableBalance(claimClaimableBalanceOp);
  }
  static beginSponsoringFutureReserves(beginSponsoringFutureReservesOp) {
    return new OperationBodyBeginSponsoringFutureReserves(
      beginSponsoringFutureReservesOp
    );
  }
  static endSponsoringFutureReserves() {
    return new OperationBodyEndSponsoringFutureReserves();
  }
  static revokeSponsorship(revokeSponsorshipOp) {
    return new OperationBodyRevokeSponsorship(revokeSponsorshipOp);
  }
  static clawback(clawbackOp) {
    return new OperationBodyClawback(clawbackOp);
  }
  static clawbackClaimableBalance(clawbackClaimableBalanceOp) {
    return new OperationBodyClawbackClaimableBalance(
      clawbackClaimableBalanceOp
    );
  }
  static setTrustLineFlags(setTrustLineFlagsOp) {
    return new OperationBodySetTrustLineFlags(setTrustLineFlagsOp);
  }
  static liquidityPoolDeposit(liquidityPoolDepositOp) {
    return new OperationBodyLiquidityPoolDeposit(liquidityPoolDepositOp);
  }
  static liquidityPoolWithdraw(liquidityPoolWithdrawOp) {
    return new OperationBodyLiquidityPoolWithdraw(liquidityPoolWithdrawOp);
  }
  static invokeHostFunction(invokeHostFunctionOp) {
    return new OperationBodyInvokeHostFunction(invokeHostFunctionOp);
  }
  static extendFootprintTtl(extendFootprintTtlOp) {
    return new OperationBodyExtendFootprintTtl(extendFootprintTtlOp);
  }
  static restoreFootprint(restoreFootprintOp) {
    return new OperationBodyRestoreFootprint(restoreFootprintOp);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new OperationBodyCreateAccount(
          CreateAccountOp.fromXdrObject(wire.createAccountOp)
        );
      case 1:
        return new OperationBodyPayment(
          PaymentOp.fromXdrObject(wire.paymentOp)
        );
      case 2:
        return new OperationBodyPathPaymentStrictReceive(
          PathPaymentStrictReceiveOp.fromXdrObject(
            wire.pathPaymentStrictReceiveOp
          )
        );
      case 3:
        return new OperationBodyManageSellOffer(
          ManageSellOfferOp.fromXdrObject(wire.manageSellOfferOp)
        );
      case 4:
        return new OperationBodyCreatePassiveSellOffer(
          CreatePassiveSellOfferOp.fromXdrObject(wire.createPassiveSellOfferOp)
        );
      case 5:
        return new OperationBodySetOptions(
          SetOptionsOp.fromXdrObject(wire.setOptionsOp)
        );
      case 6:
        return new OperationBodyChangeTrust(
          ChangeTrustOp.fromXdrObject(wire.changeTrustOp)
        );
      case 7:
        return new OperationBodyAllowTrust(
          AllowTrustOp.fromXdrObject(wire.allowTrustOp)
        );
      case 8:
        return new OperationBodyAccountMerge(
          MuxedAccount.fromXdrObject(wire.destination)
        );
      case 9:
        return new OperationBodyInflation();
      case 10:
        return new OperationBodyManageData(
          ManageDataOp.fromXdrObject(wire.manageDataOp)
        );
      case 11:
        return new OperationBodyBumpSequence(
          BumpSequenceOp.fromXdrObject(wire.bumpSequenceOp)
        );
      case 12:
        return new OperationBodyManageBuyOffer(
          ManageBuyOfferOp.fromXdrObject(wire.manageBuyOfferOp)
        );
      case 13:
        return new OperationBodyPathPaymentStrictSend(
          PathPaymentStrictSendOp.fromXdrObject(wire.pathPaymentStrictSendOp)
        );
      case 14:
        return new OperationBodyCreateClaimableBalance(
          CreateClaimableBalanceOp.fromXdrObject(wire.createClaimableBalanceOp)
        );
      case 15:
        return new OperationBodyClaimClaimableBalance(
          ClaimClaimableBalanceOp.fromXdrObject(wire.claimClaimableBalanceOp)
        );
      case 16:
        return new OperationBodyBeginSponsoringFutureReserves(
          BeginSponsoringFutureReservesOp.fromXdrObject(
            wire.beginSponsoringFutureReservesOp
          )
        );
      case 17:
        return new OperationBodyEndSponsoringFutureReserves();
      case 18:
        return new OperationBodyRevokeSponsorship(
          RevokeSponsorshipOp.fromXdrObject(wire.revokeSponsorshipOp)
        );
      case 19:
        return new OperationBodyClawback(
          ClawbackOp.fromXdrObject(wire.clawbackOp)
        );
      case 20:
        return new OperationBodyClawbackClaimableBalance(
          ClawbackClaimableBalanceOp.fromXdrObject(
            wire.clawbackClaimableBalanceOp
          )
        );
      case 21:
        return new OperationBodySetTrustLineFlags(
          SetTrustLineFlagsOp.fromXdrObject(wire.setTrustLineFlagsOp)
        );
      case 22:
        return new OperationBodyLiquidityPoolDeposit(
          LiquidityPoolDepositOp.fromXdrObject(wire.liquidityPoolDepositOp)
        );
      case 23:
        return new OperationBodyLiquidityPoolWithdraw(
          LiquidityPoolWithdrawOp.fromXdrObject(wire.liquidityPoolWithdrawOp)
        );
      case 24:
        return new OperationBodyInvokeHostFunction(
          InvokeHostFunctionOp.fromXdrObject(wire.invokeHostFunctionOp)
        );
      case 25:
        return new OperationBodyExtendFootprintTtl(
          ExtendFootprintTtlOp.fromXdrObject(wire.extendFootprintTtlOp)
        );
      case 26:
        return new OperationBodyRestoreFootprint(
          RestoreFootprintOp.fromXdrObject(wire.restoreFootprintOp)
        );
    }
    throw new XdrError(
      `OperationBody: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete OperationBody variant.
   * Use this instead of `instanceof OperationBody`: the exported `OperationBody` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `OperationBody.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _OperationBodyBase;
  }
};
var OperationBodyCreateAccount = class extends OperationBodyBase {
  type = "createAccount";
  createAccountOp;
  constructor(createAccountOp) {
    super();
    this.createAccountOp = createAccountOp;
  }
  get value() {
    return this.createAccountOp;
  }
  toXdrObject() {
    return { type: 0, createAccountOp: this.createAccountOp.toXdrObject() };
  }
};
var OperationBodyPayment = class extends OperationBodyBase {
  type = "payment";
  paymentOp;
  constructor(paymentOp) {
    super();
    this.paymentOp = paymentOp;
  }
  get value() {
    return this.paymentOp;
  }
  toXdrObject() {
    return { type: 1, paymentOp: this.paymentOp.toXdrObject() };
  }
};
var OperationBodyPathPaymentStrictReceive = class extends OperationBodyBase {
  type = "pathPaymentStrictReceive";
  pathPaymentStrictReceiveOp;
  constructor(pathPaymentStrictReceiveOp) {
    super();
    this.pathPaymentStrictReceiveOp = pathPaymentStrictReceiveOp;
  }
  get value() {
    return this.pathPaymentStrictReceiveOp;
  }
  toXdrObject() {
    return {
      type: 2,
      pathPaymentStrictReceiveOp: this.pathPaymentStrictReceiveOp.toXdrObject()
    };
  }
};
var OperationBodyManageSellOffer = class extends OperationBodyBase {
  type = "manageSellOffer";
  manageSellOfferOp;
  constructor(manageSellOfferOp) {
    super();
    this.manageSellOfferOp = manageSellOfferOp;
  }
  get value() {
    return this.manageSellOfferOp;
  }
  toXdrObject() {
    return { type: 3, manageSellOfferOp: this.manageSellOfferOp.toXdrObject() };
  }
};
var OperationBodyCreatePassiveSellOffer = class extends OperationBodyBase {
  type = "createPassiveSellOffer";
  createPassiveSellOfferOp;
  constructor(createPassiveSellOfferOp) {
    super();
    this.createPassiveSellOfferOp = createPassiveSellOfferOp;
  }
  get value() {
    return this.createPassiveSellOfferOp;
  }
  toXdrObject() {
    return {
      type: 4,
      createPassiveSellOfferOp: this.createPassiveSellOfferOp.toXdrObject()
    };
  }
};
var OperationBodySetOptions = class extends OperationBodyBase {
  type = "setOptions";
  setOptionsOp;
  constructor(setOptionsOp) {
    super();
    this.setOptionsOp = setOptionsOp;
  }
  get value() {
    return this.setOptionsOp;
  }
  toXdrObject() {
    return { type: 5, setOptionsOp: this.setOptionsOp.toXdrObject() };
  }
};
var OperationBodyChangeTrust = class extends OperationBodyBase {
  type = "changeTrust";
  changeTrustOp;
  constructor(changeTrustOp) {
    super();
    this.changeTrustOp = changeTrustOp;
  }
  get value() {
    return this.changeTrustOp;
  }
  toXdrObject() {
    return { type: 6, changeTrustOp: this.changeTrustOp.toXdrObject() };
  }
};
var OperationBodyAllowTrust = class extends OperationBodyBase {
  type = "allowTrust";
  allowTrustOp;
  constructor(allowTrustOp) {
    super();
    this.allowTrustOp = allowTrustOp;
  }
  get value() {
    return this.allowTrustOp;
  }
  toXdrObject() {
    return { type: 7, allowTrustOp: this.allowTrustOp.toXdrObject() };
  }
};
var OperationBodyAccountMerge = class extends OperationBodyBase {
  type = "accountMerge";
  destination;
  constructor(destination) {
    super();
    this.destination = destination;
  }
  get value() {
    return this.destination;
  }
  toXdrObject() {
    return { type: 8, destination: this.destination.toXdrObject() };
  }
};
var OperationBodyInflation = class extends OperationBodyBase {
  type = "inflation";
  get value() {
    return null;
  }
  toXdrObject() {
    return { type: 9 };
  }
};
var OperationBodyManageData = class extends OperationBodyBase {
  type = "manageData";
  manageDataOp;
  constructor(manageDataOp) {
    super();
    this.manageDataOp = manageDataOp;
  }
  get value() {
    return this.manageDataOp;
  }
  toXdrObject() {
    return { type: 10, manageDataOp: this.manageDataOp.toXdrObject() };
  }
};
var OperationBodyBumpSequence = class extends OperationBodyBase {
  type = "bumpSequence";
  bumpSequenceOp;
  constructor(bumpSequenceOp) {
    super();
    this.bumpSequenceOp = bumpSequenceOp;
  }
  get value() {
    return this.bumpSequenceOp;
  }
  toXdrObject() {
    return { type: 11, bumpSequenceOp: this.bumpSequenceOp.toXdrObject() };
  }
};
var OperationBodyManageBuyOffer = class extends OperationBodyBase {
  type = "manageBuyOffer";
  manageBuyOfferOp;
  constructor(manageBuyOfferOp) {
    super();
    this.manageBuyOfferOp = manageBuyOfferOp;
  }
  get value() {
    return this.manageBuyOfferOp;
  }
  toXdrObject() {
    return { type: 12, manageBuyOfferOp: this.manageBuyOfferOp.toXdrObject() };
  }
};
var OperationBodyPathPaymentStrictSend = class extends OperationBodyBase {
  type = "pathPaymentStrictSend";
  pathPaymentStrictSendOp;
  constructor(pathPaymentStrictSendOp) {
    super();
    this.pathPaymentStrictSendOp = pathPaymentStrictSendOp;
  }
  get value() {
    return this.pathPaymentStrictSendOp;
  }
  toXdrObject() {
    return {
      type: 13,
      pathPaymentStrictSendOp: this.pathPaymentStrictSendOp.toXdrObject()
    };
  }
};
var OperationBodyCreateClaimableBalance = class extends OperationBodyBase {
  type = "createClaimableBalance";
  createClaimableBalanceOp;
  constructor(createClaimableBalanceOp) {
    super();
    this.createClaimableBalanceOp = createClaimableBalanceOp;
  }
  get value() {
    return this.createClaimableBalanceOp;
  }
  toXdrObject() {
    return {
      type: 14,
      createClaimableBalanceOp: this.createClaimableBalanceOp.toXdrObject()
    };
  }
};
var OperationBodyClaimClaimableBalance = class extends OperationBodyBase {
  type = "claimClaimableBalance";
  claimClaimableBalanceOp;
  constructor(claimClaimableBalanceOp) {
    super();
    this.claimClaimableBalanceOp = claimClaimableBalanceOp;
  }
  get value() {
    return this.claimClaimableBalanceOp;
  }
  toXdrObject() {
    return {
      type: 15,
      claimClaimableBalanceOp: this.claimClaimableBalanceOp.toXdrObject()
    };
  }
};
var OperationBodyBeginSponsoringFutureReserves = class extends OperationBodyBase {
  type = "beginSponsoringFutureReserves";
  beginSponsoringFutureReservesOp;
  constructor(beginSponsoringFutureReservesOp) {
    super();
    this.beginSponsoringFutureReservesOp = beginSponsoringFutureReservesOp;
  }
  get value() {
    return this.beginSponsoringFutureReservesOp;
  }
  toXdrObject() {
    return {
      type: 16,
      beginSponsoringFutureReservesOp: this.beginSponsoringFutureReservesOp.toXdrObject()
    };
  }
};
var OperationBodyEndSponsoringFutureReserves = class extends OperationBodyBase {
  type = "endSponsoringFutureReserves";
  get value() {
    return null;
  }
  toXdrObject() {
    return { type: 17 };
  }
};
var OperationBodyRevokeSponsorship = class extends OperationBodyBase {
  type = "revokeSponsorship";
  revokeSponsorshipOp;
  constructor(revokeSponsorshipOp) {
    super();
    this.revokeSponsorshipOp = revokeSponsorshipOp;
  }
  get value() {
    return this.revokeSponsorshipOp;
  }
  toXdrObject() {
    return {
      type: 18,
      revokeSponsorshipOp: this.revokeSponsorshipOp.toXdrObject()
    };
  }
};
var OperationBodyClawback = class extends OperationBodyBase {
  type = "clawback";
  clawbackOp;
  constructor(clawbackOp) {
    super();
    this.clawbackOp = clawbackOp;
  }
  get value() {
    return this.clawbackOp;
  }
  toXdrObject() {
    return { type: 19, clawbackOp: this.clawbackOp.toXdrObject() };
  }
};
var OperationBodyClawbackClaimableBalance = class extends OperationBodyBase {
  type = "clawbackClaimableBalance";
  clawbackClaimableBalanceOp;
  constructor(clawbackClaimableBalanceOp) {
    super();
    this.clawbackClaimableBalanceOp = clawbackClaimableBalanceOp;
  }
  get value() {
    return this.clawbackClaimableBalanceOp;
  }
  toXdrObject() {
    return {
      type: 20,
      clawbackClaimableBalanceOp: this.clawbackClaimableBalanceOp.toXdrObject()
    };
  }
};
var OperationBodySetTrustLineFlags = class extends OperationBodyBase {
  type = "setTrustLineFlags";
  setTrustLineFlagsOp;
  constructor(setTrustLineFlagsOp) {
    super();
    this.setTrustLineFlagsOp = setTrustLineFlagsOp;
  }
  get value() {
    return this.setTrustLineFlagsOp;
  }
  toXdrObject() {
    return {
      type: 21,
      setTrustLineFlagsOp: this.setTrustLineFlagsOp.toXdrObject()
    };
  }
};
var OperationBodyLiquidityPoolDeposit = class extends OperationBodyBase {
  type = "liquidityPoolDeposit";
  liquidityPoolDepositOp;
  constructor(liquidityPoolDepositOp) {
    super();
    this.liquidityPoolDepositOp = liquidityPoolDepositOp;
  }
  get value() {
    return this.liquidityPoolDepositOp;
  }
  toXdrObject() {
    return {
      type: 22,
      liquidityPoolDepositOp: this.liquidityPoolDepositOp.toXdrObject()
    };
  }
};
var OperationBodyLiquidityPoolWithdraw = class extends OperationBodyBase {
  type = "liquidityPoolWithdraw";
  liquidityPoolWithdrawOp;
  constructor(liquidityPoolWithdrawOp) {
    super();
    this.liquidityPoolWithdrawOp = liquidityPoolWithdrawOp;
  }
  get value() {
    return this.liquidityPoolWithdrawOp;
  }
  toXdrObject() {
    return {
      type: 23,
      liquidityPoolWithdrawOp: this.liquidityPoolWithdrawOp.toXdrObject()
    };
  }
};
var OperationBodyInvokeHostFunction = class extends OperationBodyBase {
  type = "invokeHostFunction";
  invokeHostFunctionOp;
  constructor(invokeHostFunctionOp) {
    super();
    this.invokeHostFunctionOp = invokeHostFunctionOp;
  }
  get value() {
    return this.invokeHostFunctionOp;
  }
  toXdrObject() {
    return {
      type: 24,
      invokeHostFunctionOp: this.invokeHostFunctionOp.toXdrObject()
    };
  }
};
var OperationBodyExtendFootprintTtl = class extends OperationBodyBase {
  type = "extendFootprintTtl";
  extendFootprintTtlOp;
  constructor(extendFootprintTtlOp) {
    super();
    this.extendFootprintTtlOp = extendFootprintTtlOp;
  }
  get value() {
    return this.extendFootprintTtlOp;
  }
  toXdrObject() {
    return {
      type: 25,
      extendFootprintTtlOp: this.extendFootprintTtlOp.toXdrObject()
    };
  }
};
var OperationBodyRestoreFootprint = class extends OperationBodyBase {
  type = "restoreFootprint";
  restoreFootprintOp;
  constructor(restoreFootprintOp) {
    super();
    this.restoreFootprintOp = restoreFootprintOp;
  }
  get value() {
    return this.restoreFootprintOp;
  }
  toXdrObject() {
    return {
      type: 26,
      restoreFootprintOp: this.restoreFootprintOp.toXdrObject()
    };
  }
};
var OperationBody = OperationBodyBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/operation.js
var Operation = class _Operation extends XdrValue {
  sourceAccount;
  body;
  static schema = struct("Operation", {
    sourceAccount: option(MuxedAccount.schema),
    body: OperationBody.schema
  });
  constructor(input) {
    super();
    this.sourceAccount = input.sourceAccount;
    this.body = input.body;
  }
  toXdrObject() {
    return {
      sourceAccount: this.sourceAccount === null ? null : this.sourceAccount.toXdrObject(),
      body: this.body.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _Operation({
      sourceAccount: wire.sourceAccount === null ? null : MuxedAccount.fromXdrObject(wire.sourceAccount),
      body: OperationBody.fromXdrObject(wire.body)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/transaction-v0-ext.js
var TransactionV0ExtBase = class _TransactionV0ExtBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _TransactionV0ExtBase) {
      throw new TypeError(
        "new xdr.TransactionV0Ext(...) is not supported: XDR unions are built from per-variant factories. Call xdr.TransactionV0Ext.v0() (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "TransactionV0Ext",
    {
      switchOn: int32(),
      cases: [case_("v0", 0, void_())],
      switchKey: "v"
    }
  );
  static v0() {
    return new TransactionV0ExtV0();
  }
  static fromXdrObject(wire) {
    switch (wire.v) {
      case 0:
        return new TransactionV0ExtV0();
    }
    throw new XdrError(
      `TransactionV0Ext: unknown v ${wire.v}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete TransactionV0Ext variant.
   * Use this instead of `instanceof TransactionV0Ext`: the exported `TransactionV0Ext` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `TransactionV0Ext.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _TransactionV0ExtBase;
  }
};
var TransactionV0ExtV0 = class extends TransactionV0ExtBase {
  type = "v0";
  get value() {
    return null;
  }
  toXdrObject() {
    return { v: 0 };
  }
};
var TransactionV0Ext = TransactionV0ExtBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/transaction-v0.js
var TransactionV0 = class _TransactionV0 extends XdrValue {
  sourceAccountEd25519;
  fee;
  seqNum;
  timeBounds;
  memo;
  operations;
  ext;
  static schema = struct("TransactionV0", {
    sourceAccountEd25519: Uint256Bytes.schema,
    fee: uint32(),
    seqNum: int64(),
    timeBounds: option(TimeBounds.schema),
    memo: Memo$1.schema,
    operations: array(Operation.schema, 100),
    ext: TransactionV0Ext.schema
  });
  constructor(input) {
    super();
    this.sourceAccountEd25519 = input.sourceAccountEd25519 instanceof Uint256Bytes ? input.sourceAccountEd25519 : new Uint256Bytes(input.sourceAccountEd25519);
    this.fee = input.fee;
    this.seqNum = input.seqNum;
    this.timeBounds = input.timeBounds;
    this.memo = input.memo;
    this.operations = input.operations;
    this.ext = input.ext;
  }
  toXdrObject() {
    return {
      sourceAccountEd25519: this.sourceAccountEd25519.toXdrObject(),
      fee: this.fee,
      seqNum: this.seqNum,
      timeBounds: this.timeBounds === null ? null : this.timeBounds.toXdrObject(),
      memo: this.memo.toXdrObject(),
      operations: this.operations.map((v) => v.toXdrObject()),
      ext: this.ext.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _TransactionV0({
      sourceAccountEd25519: Uint256Bytes.fromXdrObject(
        wire.sourceAccountEd25519
      ),
      fee: wire.fee,
      seqNum: wire.seqNum,
      timeBounds: wire.timeBounds === null ? null : TimeBounds.fromXdrObject(wire.timeBounds),
      memo: Memo$1.fromXdrObject(wire.memo),
      operations: wire.operations.map((w) => Operation.fromXdrObject(w)),
      ext: TransactionV0Ext.fromXdrObject(wire.ext)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/signature-hint.js
var SignatureHint = class _SignatureHint extends BytesValue {
  static byteLength = 4;
  static encoding = "hex";
  static schema = opaque(4, "SignatureHint");
  static fromXdrObject(wire) {
    return new _SignatureHint(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/decorated-signature.js
var DecoratedSignature = class _DecoratedSignature extends XdrValue {
  hint;
  signature;
  static schema = struct(
    "DecoratedSignature",
    {
      hint: SignatureHint.schema,
      signature: Signature.schema
    }
  );
  constructor(input) {
    super();
    this.hint = input.hint instanceof SignatureHint ? input.hint : new SignatureHint(input.hint);
    this.signature = input.signature instanceof Signature ? input.signature : new Signature(input.signature);
  }
  toXdrObject() {
    return {
      hint: this.hint.toXdrObject(),
      signature: this.signature.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _DecoratedSignature({
      hint: SignatureHint.fromXdrObject(wire.hint),
      signature: Signature.fromXdrObject(wire.signature)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/transaction-v0-envelope.js
var TransactionV0Envelope = class _TransactionV0Envelope extends XdrValue {
  tx;
  signatures;
  static schema = struct(
    "TransactionV0Envelope",
    {
      tx: TransactionV0.schema,
      signatures: array(DecoratedSignature.schema, 20)
    }
  );
  constructor(input) {
    super();
    this.tx = input.tx;
    this.signatures = input.signatures;
  }
  toXdrObject() {
    return {
      tx: this.tx.toXdrObject(),
      signatures: this.signatures.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _TransactionV0Envelope({
      tx: TransactionV0.fromXdrObject(wire.tx),
      signatures: wire.signatures.map(
        (w) => DecoratedSignature.fromXdrObject(w)
      )
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/precondition-type.js
var PreconditionType = class _PreconditionType extends EnumValue {
  static precondNone = new _PreconditionType("precondNone", 0);
  static precondTime = new _PreconditionType("precondTime", 1);
  static precondV2 = new _PreconditionType("precondV2", 2);
  static schema = withMemberPrefix(
    enumType("PreconditionType", {
      precondNone: 0,
      precondTime: 1,
      precondV2: 2
    }),
    "precond"
  );
  static fromValue(value) {
    return enumFromValue(
      "PreconditionType",
      _PreconditionType.schema,
      _PreconditionType,
      value
    );
  }
  static fromName(name) {
    return enumFromName("PreconditionType", _PreconditionType, name);
  }
  static fromXdrObject(wire) {
    return _PreconditionType.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-bounds.js
var LedgerBounds = class _LedgerBounds extends XdrValue {
  minLedger;
  maxLedger;
  static schema = struct("LedgerBounds", {
    minLedger: uint32(),
    maxLedger: uint32()
  });
  constructor(input) {
    super();
    this.minLedger = input.minLedger;
    this.maxLedger = input.maxLedger;
  }
  toXdrObject() {
    return {
      minLedger: this.minLedger,
      maxLedger: this.maxLedger
    };
  }
  static fromXdrObject(wire) {
    return new _LedgerBounds({
      minLedger: wire.minLedger,
      maxLedger: wire.maxLedger
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/preconditions-v2.js
var PreconditionsV2 = class _PreconditionsV2 extends XdrValue {
  timeBounds;
  ledgerBounds;
  minSeqNum;
  minSeqAge;
  minSeqLedgerGap;
  extraSigners;
  static schema = struct(
    "PreconditionsV2",
    {
      timeBounds: option(TimeBounds.schema),
      ledgerBounds: option(LedgerBounds.schema),
      minSeqNum: option(int64()),
      minSeqAge: uint64(),
      minSeqLedgerGap: uint32(),
      extraSigners: array(SignerKey$1.schema, 2)
    }
  );
  constructor(input) {
    super();
    this.timeBounds = input.timeBounds;
    this.ledgerBounds = input.ledgerBounds;
    this.minSeqNum = input.minSeqNum;
    this.minSeqAge = input.minSeqAge;
    this.minSeqLedgerGap = input.minSeqLedgerGap;
    this.extraSigners = input.extraSigners;
  }
  toXdrObject() {
    return {
      timeBounds: this.timeBounds === null ? null : this.timeBounds.toXdrObject(),
      ledgerBounds: this.ledgerBounds === null ? null : this.ledgerBounds.toXdrObject(),
      minSeqNum: this.minSeqNum,
      minSeqAge: this.minSeqAge,
      minSeqLedgerGap: this.minSeqLedgerGap,
      extraSigners: this.extraSigners.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _PreconditionsV2({
      timeBounds: wire.timeBounds === null ? null : TimeBounds.fromXdrObject(wire.timeBounds),
      ledgerBounds: wire.ledgerBounds === null ? null : LedgerBounds.fromXdrObject(wire.ledgerBounds),
      minSeqNum: wire.minSeqNum,
      minSeqAge: wire.minSeqAge,
      minSeqLedgerGap: wire.minSeqLedgerGap,
      extraSigners: wire.extraSigners.map((w) => SignerKey$1.fromXdrObject(w))
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/preconditions.js
var PreconditionsBase = class _PreconditionsBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _PreconditionsBase) {
      throw new TypeError(
        "new xdr.Preconditions(...) is not supported: XDR unions are built from per-variant factories. Call xdr.Preconditions.precondNone() (or another arm factory) instead."
      );
    }
  }
  static schema = union("Preconditions", {
    switchOn: PreconditionType.schema,
    cases: [
      case_("precondNone", 0, void_()),
      case_("precondTime", 1, field("timeBounds", TimeBounds.schema)),
      case_("precondV2", 2, field("v2", PreconditionsV2.schema))
    ]
  });
  static precondNone() {
    return new PreconditionsNone();
  }
  static precondTime(timeBounds) {
    return new PreconditionsTime(timeBounds);
  }
  static precondV2(v2) {
    return new PreconditionsV2Arm(v2);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new PreconditionsNone();
      case 1:
        return new PreconditionsTime(TimeBounds.fromXdrObject(wire.timeBounds));
      case 2:
        return new PreconditionsV2Arm(PreconditionsV2.fromXdrObject(wire.v2));
    }
    throw new XdrError(
      `Preconditions: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete Preconditions variant.
   * Use this instead of `instanceof Preconditions`: the exported `Preconditions` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `Preconditions.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _PreconditionsBase;
  }
};
var PreconditionsNone = class extends PreconditionsBase {
  type = "precondNone";
  get value() {
    return null;
  }
  toXdrObject() {
    return { type: 0 };
  }
};
var PreconditionsTime = class extends PreconditionsBase {
  type = "precondTime";
  timeBounds;
  constructor(timeBounds) {
    super();
    this.timeBounds = timeBounds;
  }
  get value() {
    return this.timeBounds;
  }
  toXdrObject() {
    return { type: 1, timeBounds: this.timeBounds.toXdrObject() };
  }
};
var PreconditionsV2Arm = class extends PreconditionsBase {
  type = "precondV2";
  v2;
  constructor(v2) {
    super();
    this.v2 = v2;
  }
  get value() {
    return this.v2;
  }
  toXdrObject() {
    return { type: 2, v2: this.v2.toXdrObject() };
  }
};
var Preconditions = PreconditionsBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/soroban-resources-ext-v0.js
var SorobanResourcesExtV0 = class _SorobanResourcesExtV0 extends XdrValue {
  archivedSorobanEntries;
  static schema = struct(
    "SorobanResourcesExtV0",
    {
      archivedSorobanEntries: array(uint32(), UNBOUNDED_MAX_LENGTH)
    }
  );
  constructor(input) {
    super();
    this.archivedSorobanEntries = input.archivedSorobanEntries;
  }
  toXdrObject() {
    return {
      archivedSorobanEntries: this.archivedSorobanEntries
    };
  }
  static fromXdrObject(wire) {
    return new _SorobanResourcesExtV0({
      archivedSorobanEntries: wire.archivedSorobanEntries
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/soroban-transaction-data-ext.js
var SorobanTransactionDataExtBase = class _SorobanTransactionDataExtBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _SorobanTransactionDataExtBase) {
      throw new TypeError(
        "new xdr.SorobanTransactionDataExt(...) is not supported: XDR unions are built from per-variant factories. Call xdr.SorobanTransactionDataExt.v0() (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "SorobanTransactionDataExt",
    {
      switchOn: int32(),
      cases: [
        case_("v0", 0, void_()),
        case_(
          "resourceExt",
          1,
          field("resourceExt", SorobanResourcesExtV0.schema)
        )
      ],
      switchKey: "v"
    }
  );
  static v0() {
    return new SorobanTransactionDataExtV0();
  }
  static resourceExt(resourceExt) {
    return new SorobanTransactionDataExtResourceExt(resourceExt);
  }
  static fromXdrObject(wire) {
    switch (wire.v) {
      case 0:
        return new SorobanTransactionDataExtV0();
      case 1:
        return new SorobanTransactionDataExtResourceExt(
          SorobanResourcesExtV0.fromXdrObject(wire.resourceExt)
        );
    }
    throw new XdrError(
      `SorobanTransactionDataExt: unknown v ${wire.v}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete SorobanTransactionDataExt variant.
   * Use this instead of `instanceof SorobanTransactionDataExt`: the exported `SorobanTransactionDataExt` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `SorobanTransactionDataExt.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _SorobanTransactionDataExtBase;
  }
};
var SorobanTransactionDataExtV0 = class extends SorobanTransactionDataExtBase {
  type = "v0";
  get value() {
    return null;
  }
  toXdrObject() {
    return { v: 0 };
  }
};
var SorobanTransactionDataExtResourceExt = class extends SorobanTransactionDataExtBase {
  type = "resourceExt";
  resourceExt;
  constructor(resourceExt) {
    super();
    this.resourceExt = resourceExt;
  }
  get value() {
    return this.resourceExt;
  }
  toXdrObject() {
    return { v: 1, resourceExt: this.resourceExt.toXdrObject() };
  }
};
var SorobanTransactionDataExt = SorobanTransactionDataExtBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/ledger-footprint.js
var LedgerFootprint = class _LedgerFootprint extends XdrValue {
  readOnly;
  readWrite;
  static schema = struct(
    "LedgerFootprint",
    {
      readOnly: array(LedgerKey.schema, UNBOUNDED_MAX_LENGTH),
      readWrite: array(LedgerKey.schema, UNBOUNDED_MAX_LENGTH)
    }
  );
  constructor(input) {
    super();
    this.readOnly = input.readOnly;
    this.readWrite = input.readWrite;
  }
  toXdrObject() {
    return {
      readOnly: this.readOnly.map((v) => v.toXdrObject()),
      readWrite: this.readWrite.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _LedgerFootprint({
      readOnly: wire.readOnly.map((w) => LedgerKey.fromXdrObject(w)),
      readWrite: wire.readWrite.map((w) => LedgerKey.fromXdrObject(w))
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/soroban-resources.js
var SorobanResources = class _SorobanResources extends XdrValue {
  footprint;
  instructions;
  diskReadBytes;
  writeBytes;
  static schema = struct(
    "SorobanResources",
    {
      footprint: LedgerFootprint.schema,
      instructions: uint32(),
      diskReadBytes: uint32(),
      writeBytes: uint32()
    }
  );
  constructor(input) {
    super();
    this.footprint = input.footprint;
    this.instructions = input.instructions;
    this.diskReadBytes = input.diskReadBytes;
    this.writeBytes = input.writeBytes;
  }
  toXdrObject() {
    return {
      footprint: this.footprint.toXdrObject(),
      instructions: this.instructions,
      diskReadBytes: this.diskReadBytes,
      writeBytes: this.writeBytes
    };
  }
  static fromXdrObject(wire) {
    return new _SorobanResources({
      footprint: LedgerFootprint.fromXdrObject(wire.footprint),
      instructions: wire.instructions,
      diskReadBytes: wire.diskReadBytes,
      writeBytes: wire.writeBytes
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/soroban-transaction-data.js
var SorobanTransactionData = class _SorobanTransactionData extends XdrValue {
  ext;
  resources;
  resourceFee;
  static schema = struct(
    "SorobanTransactionData",
    {
      ext: SorobanTransactionDataExt.schema,
      resources: SorobanResources.schema,
      resourceFee: int64()
    }
  );
  constructor(input) {
    super();
    this.ext = input.ext;
    this.resources = input.resources;
    this.resourceFee = input.resourceFee;
  }
  toXdrObject() {
    return {
      ext: this.ext.toXdrObject(),
      resources: this.resources.toXdrObject(),
      resourceFee: this.resourceFee
    };
  }
  static fromXdrObject(wire) {
    return new _SorobanTransactionData({
      ext: SorobanTransactionDataExt.fromXdrObject(wire.ext),
      resources: SorobanResources.fromXdrObject(wire.resources),
      resourceFee: wire.resourceFee
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/transaction-ext.js
var TransactionExtBase = class _TransactionExtBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _TransactionExtBase) {
      throw new TypeError(
        "new xdr.TransactionExt(...) is not supported: XDR unions are built from per-variant factories. Call xdr.TransactionExt.v0() (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "TransactionExt",
    {
      switchOn: int32(),
      cases: [
        case_("v0", 0, void_()),
        case_(
          "sorobanData",
          1,
          field("sorobanData", SorobanTransactionData.schema)
        )
      ],
      switchKey: "v"
    }
  );
  static v0() {
    return new TransactionExtV0();
  }
  static sorobanData(sorobanData) {
    return new TransactionExtSorobanData(sorobanData);
  }
  static fromXdrObject(wire) {
    switch (wire.v) {
      case 0:
        return new TransactionExtV0();
      case 1:
        return new TransactionExtSorobanData(
          SorobanTransactionData.fromXdrObject(wire.sorobanData)
        );
    }
    throw new XdrError(
      `TransactionExt: unknown v ${wire.v}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete TransactionExt variant.
   * Use this instead of `instanceof TransactionExt`: the exported `TransactionExt` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `TransactionExt.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _TransactionExtBase;
  }
};
var TransactionExtV0 = class extends TransactionExtBase {
  type = "v0";
  get value() {
    return null;
  }
  toXdrObject() {
    return { v: 0 };
  }
};
var TransactionExtSorobanData = class extends TransactionExtBase {
  type = "sorobanData";
  sorobanData;
  constructor(sorobanData) {
    super();
    this.sorobanData = sorobanData;
  }
  get value() {
    return this.sorobanData;
  }
  toXdrObject() {
    return { v: 1, sorobanData: this.sorobanData.toXdrObject() };
  }
};
var TransactionExt = TransactionExtBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/transaction.js
var Transaction$1 = class Transaction extends XdrValue {
  sourceAccount;
  fee;
  seqNum;
  cond;
  memo;
  operations;
  ext;
  static schema = struct("Transaction", {
    sourceAccount: MuxedAccount.schema,
    fee: uint32(),
    seqNum: int64(),
    cond: Preconditions.schema,
    memo: Memo$1.schema,
    operations: array(Operation.schema, 100),
    ext: TransactionExt.schema
  });
  constructor(input) {
    super();
    this.sourceAccount = input.sourceAccount;
    this.fee = input.fee;
    this.seqNum = input.seqNum;
    this.cond = input.cond;
    this.memo = input.memo;
    this.operations = input.operations;
    this.ext = input.ext;
  }
  toXdrObject() {
    return {
      sourceAccount: this.sourceAccount.toXdrObject(),
      fee: this.fee,
      seqNum: this.seqNum,
      cond: this.cond.toXdrObject(),
      memo: this.memo.toXdrObject(),
      operations: this.operations.map((v) => v.toXdrObject()),
      ext: this.ext.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new Transaction({
      sourceAccount: MuxedAccount.fromXdrObject(wire.sourceAccount),
      fee: wire.fee,
      seqNum: wire.seqNum,
      cond: Preconditions.fromXdrObject(wire.cond),
      memo: Memo$1.fromXdrObject(wire.memo),
      operations: wire.operations.map((w) => Operation.fromXdrObject(w)),
      ext: TransactionExt.fromXdrObject(wire.ext)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/transaction-v1-envelope.js
var TransactionV1Envelope = class _TransactionV1Envelope extends XdrValue {
  tx;
  signatures;
  static schema = struct(
    "TransactionV1Envelope",
    {
      tx: Transaction$1.schema,
      signatures: array(DecoratedSignature.schema, 20)
    }
  );
  constructor(input) {
    super();
    this.tx = input.tx;
    this.signatures = input.signatures;
  }
  toXdrObject() {
    return {
      tx: this.tx.toXdrObject(),
      signatures: this.signatures.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _TransactionV1Envelope({
      tx: Transaction$1.fromXdrObject(wire.tx),
      signatures: wire.signatures.map(
        (w) => DecoratedSignature.fromXdrObject(w)
      )
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/fee-bump-transaction-inner-tx.js
var FeeBumpTransactionInnerTxBase = class _FeeBumpTransactionInnerTxBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _FeeBumpTransactionInnerTxBase) {
      throw new TypeError(
        "new xdr.FeeBumpTransactionInnerTx(...) is not supported: XDR unions are built from per-variant factories. Call xdr.FeeBumpTransactionInnerTx.envelopeTypeTx(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "FeeBumpTransactionInnerTx",
    {
      switchOn: EnvelopeType.schema,
      cases: [
        case_("envelopeTypeTx", 2, field("v1", TransactionV1Envelope.schema))
      ]
    }
  );
  static envelopeTypeTx(v1) {
    return new FeeBumpTransactionInnerTxTx(v1);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 2:
        return new FeeBumpTransactionInnerTxTx(
          TransactionV1Envelope.fromXdrObject(wire.v1)
        );
    }
    throw new XdrError(
      `FeeBumpTransactionInnerTx: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete FeeBumpTransactionInnerTx variant.
   * Use this instead of `instanceof FeeBumpTransactionInnerTx`: the exported `FeeBumpTransactionInnerTx` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `FeeBumpTransactionInnerTx.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _FeeBumpTransactionInnerTxBase;
  }
};
var FeeBumpTransactionInnerTxTx = class extends FeeBumpTransactionInnerTxBase {
  type = "envelopeTypeTx";
  v1;
  constructor(v1) {
    super();
    this.v1 = v1;
  }
  get value() {
    return this.v1;
  }
  toXdrObject() {
    return { type: 2, v1: this.v1.toXdrObject() };
  }
};
var FeeBumpTransactionInnerTx = FeeBumpTransactionInnerTxBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/fee-bump-transaction-ext.js
var FeeBumpTransactionExtBase = class _FeeBumpTransactionExtBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _FeeBumpTransactionExtBase) {
      throw new TypeError(
        "new xdr.FeeBumpTransactionExt(...) is not supported: XDR unions are built from per-variant factories. Call xdr.FeeBumpTransactionExt.v0() (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "FeeBumpTransactionExt",
    {
      switchOn: int32(),
      cases: [case_("v0", 0, void_())],
      switchKey: "v"
    }
  );
  static v0() {
    return new FeeBumpTransactionExtV0();
  }
  static fromXdrObject(wire) {
    switch (wire.v) {
      case 0:
        return new FeeBumpTransactionExtV0();
    }
    throw new XdrError(
      `FeeBumpTransactionExt: unknown v ${wire.v}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete FeeBumpTransactionExt variant.
   * Use this instead of `instanceof FeeBumpTransactionExt`: the exported `FeeBumpTransactionExt` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `FeeBumpTransactionExt.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _FeeBumpTransactionExtBase;
  }
};
var FeeBumpTransactionExtV0 = class extends FeeBumpTransactionExtBase {
  type = "v0";
  get value() {
    return null;
  }
  toXdrObject() {
    return { v: 0 };
  }
};
var FeeBumpTransactionExt = FeeBumpTransactionExtBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/fee-bump-transaction.js
var FeeBumpTransaction$1 = class FeeBumpTransaction extends XdrValue {
  feeSource;
  fee;
  innerTx;
  ext;
  static schema = struct(
    "FeeBumpTransaction",
    {
      feeSource: MuxedAccount.schema,
      fee: int64(),
      innerTx: FeeBumpTransactionInnerTx.schema,
      ext: FeeBumpTransactionExt.schema
    }
  );
  constructor(input) {
    super();
    this.feeSource = input.feeSource;
    this.fee = input.fee;
    this.innerTx = input.innerTx;
    this.ext = input.ext;
  }
  toXdrObject() {
    return {
      feeSource: this.feeSource.toXdrObject(),
      fee: this.fee,
      innerTx: this.innerTx.toXdrObject(),
      ext: this.ext.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new FeeBumpTransaction({
      feeSource: MuxedAccount.fromXdrObject(wire.feeSource),
      fee: wire.fee,
      innerTx: FeeBumpTransactionInnerTx.fromXdrObject(wire.innerTx),
      ext: FeeBumpTransactionExt.fromXdrObject(wire.ext)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/fee-bump-transaction-envelope.js
var FeeBumpTransactionEnvelope = class _FeeBumpTransactionEnvelope extends XdrValue {
  tx;
  signatures;
  static schema = struct(
    "FeeBumpTransactionEnvelope",
    {
      tx: FeeBumpTransaction$1.schema,
      signatures: array(DecoratedSignature.schema, 20)
    }
  );
  constructor(input) {
    super();
    this.tx = input.tx;
    this.signatures = input.signatures;
  }
  toXdrObject() {
    return {
      tx: this.tx.toXdrObject(),
      signatures: this.signatures.map((v) => v.toXdrObject())
    };
  }
  static fromXdrObject(wire) {
    return new _FeeBumpTransactionEnvelope({
      tx: FeeBumpTransaction$1.fromXdrObject(wire.tx),
      signatures: wire.signatures.map(
        (w) => DecoratedSignature.fromXdrObject(w)
      )
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/transaction-envelope.js
var TransactionEnvelopeBase = class _TransactionEnvelopeBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _TransactionEnvelopeBase) {
      throw new TypeError(
        "new xdr.TransactionEnvelope(...) is not supported: XDR unions are built from per-variant factories. Call xdr.TransactionEnvelope.envelopeTypeTxV0(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "TransactionEnvelope",
    {
      switchOn: EnvelopeType.schema,
      cases: [
        case_("envelopeTypeTxV0", 0, field("v0", TransactionV0Envelope.schema)),
        case_("envelopeTypeTx", 2, field("v1", TransactionV1Envelope.schema)),
        case_(
          "envelopeTypeTxFeeBump",
          5,
          field("feeBump", FeeBumpTransactionEnvelope.schema)
        )
      ]
    }
  );
  static envelopeTypeTxV0(v0) {
    return new TransactionEnvelopeTxV0(v0);
  }
  static envelopeTypeTx(v1) {
    return new TransactionEnvelopeTx(v1);
  }
  static envelopeTypeTxFeeBump(feeBump) {
    return new TransactionEnvelopeTxFeeBump(feeBump);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 0:
        return new TransactionEnvelopeTxV0(
          TransactionV0Envelope.fromXdrObject(wire.v0)
        );
      case 2:
        return new TransactionEnvelopeTx(
          TransactionV1Envelope.fromXdrObject(wire.v1)
        );
      case 5:
        return new TransactionEnvelopeTxFeeBump(
          FeeBumpTransactionEnvelope.fromXdrObject(wire.feeBump)
        );
    }
    throw new XdrError(
      `TransactionEnvelope: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete TransactionEnvelope variant.
   * Use this instead of `instanceof TransactionEnvelope`: the exported `TransactionEnvelope` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `TransactionEnvelope.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _TransactionEnvelopeBase;
  }
};
var TransactionEnvelopeTxV0 = class extends TransactionEnvelopeBase {
  type = "envelopeTypeTxV0";
  v0;
  constructor(v0) {
    super();
    this.v0 = v0;
  }
  get value() {
    return this.v0;
  }
  toXdrObject() {
    return { type: 0, v0: this.v0.toXdrObject() };
  }
};
var TransactionEnvelopeTx = class extends TransactionEnvelopeBase {
  type = "envelopeTypeTx";
  v1;
  constructor(v1) {
    super();
    this.v1 = v1;
  }
  get value() {
    return this.v1;
  }
  toXdrObject() {
    return { type: 2, v1: this.v1.toXdrObject() };
  }
};
var TransactionEnvelopeTxFeeBump = class extends TransactionEnvelopeBase {
  type = "envelopeTypeTxFeeBump";
  feeBump;
  constructor(feeBump) {
    super();
    this.feeBump = feeBump;
  }
  get value() {
    return this.feeBump;
  }
  toXdrObject() {
    return { type: 5, feeBump: this.feeBump.toXdrObject() };
  }
};
var TransactionEnvelope = TransactionEnvelopeBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/hash-id-preimage-operation-id.js
var HashIdPreimageOperationId = class _HashIdPreimageOperationId extends XdrValue {
  sourceAccount;
  seqNum;
  opNum;
  static schema = struct(
    "HashIdPreimageOperationId",
    {
      sourceAccount: PublicKey.schema,
      seqNum: int64(),
      opNum: uint32()
    }
  );
  constructor(input) {
    super();
    this.sourceAccount = input.sourceAccount;
    this.seqNum = input.seqNum;
    this.opNum = input.opNum;
  }
  toXdrObject() {
    return {
      sourceAccount: this.sourceAccount.toXdrObject(),
      seqNum: this.seqNum,
      opNum: this.opNum
    };
  }
  static fromXdrObject(wire) {
    return new _HashIdPreimageOperationId({
      sourceAccount: PublicKey.fromXdrObject(wire.sourceAccount),
      seqNum: wire.seqNum,
      opNum: wire.opNum
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/hash-id-preimage-revoke-id.js
var HashIdPreimageRevokeId = class _HashIdPreimageRevokeId extends XdrValue {
  sourceAccount;
  seqNum;
  opNum;
  liquidityPoolId;
  asset;
  static schema = struct(
    "HashIdPreimageRevokeId",
    {
      sourceAccount: PublicKey.schema,
      seqNum: int64(),
      opNum: uint32(),
      liquidityPoolId: PoolId.schema,
      asset: Asset$1.schema
    }
  );
  constructor(input) {
    super();
    this.sourceAccount = input.sourceAccount;
    this.seqNum = input.seqNum;
    this.opNum = input.opNum;
    this.liquidityPoolId = input.liquidityPoolId;
    this.asset = input.asset;
  }
  toXdrObject() {
    return {
      sourceAccount: this.sourceAccount.toXdrObject(),
      seqNum: this.seqNum,
      opNum: this.opNum,
      liquidityPoolId: this.liquidityPoolId.toXdrObject(),
      asset: this.asset.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _HashIdPreimageRevokeId({
      sourceAccount: PublicKey.fromXdrObject(wire.sourceAccount),
      seqNum: wire.seqNum,
      opNum: wire.opNum,
      liquidityPoolId: PoolId.fromXdrObject(wire.liquidityPoolId),
      asset: Asset$1.fromXdrObject(wire.asset)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/hash-id-preimage-contract-id.js
var HashIdPreimageContractId = class _HashIdPreimageContractId extends XdrValue {
  networkId;
  contractIdPreimage;
  static schema = struct(
    "HashIdPreimageContractId",
    {
      networkId: Hash.schema,
      contractIdPreimage: ContractIdPreimage.schema
    }
  );
  constructor(input) {
    super();
    this.networkId = input.networkId instanceof Hash ? input.networkId : new Hash(input.networkId);
    this.contractIdPreimage = input.contractIdPreimage;
  }
  toXdrObject() {
    return {
      networkId: this.networkId.toXdrObject(),
      contractIdPreimage: this.contractIdPreimage.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _HashIdPreimageContractId({
      networkId: Hash.fromXdrObject(wire.networkId),
      contractIdPreimage: ContractIdPreimage.fromXdrObject(
        wire.contractIdPreimage
      )
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/hash-id-preimage-soroban-authorization.js
var HashIdPreimageSorobanAuthorization = class _HashIdPreimageSorobanAuthorization extends XdrValue {
  networkId;
  nonce;
  signatureExpirationLedger;
  invocation;
  static schema = struct("HashIdPreimageSorobanAuthorization", {
    networkId: Hash.schema,
    nonce: int64(),
    signatureExpirationLedger: uint32(),
    invocation: SorobanAuthorizedInvocation.schema
  });
  constructor(input) {
    super();
    this.networkId = input.networkId instanceof Hash ? input.networkId : new Hash(input.networkId);
    this.nonce = input.nonce;
    this.signatureExpirationLedger = input.signatureExpirationLedger;
    this.invocation = input.invocation;
  }
  toXdrObject() {
    return {
      networkId: this.networkId.toXdrObject(),
      nonce: this.nonce,
      signatureExpirationLedger: this.signatureExpirationLedger,
      invocation: this.invocation.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _HashIdPreimageSorobanAuthorization({
      networkId: Hash.fromXdrObject(wire.networkId),
      nonce: wire.nonce,
      signatureExpirationLedger: wire.signatureExpirationLedger,
      invocation: SorobanAuthorizedInvocation.fromXdrObject(wire.invocation)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/hash-id-preimage-soroban-authorization-with-address.js
var HashIdPreimageSorobanAuthorizationWithAddress = class _HashIdPreimageSorobanAuthorizationWithAddress extends XdrValue {
  networkId;
  nonce;
  signatureExpirationLedger;
  address;
  invocation;
  static schema = struct("HashIdPreimageSorobanAuthorizationWithAddress", {
    networkId: Hash.schema,
    nonce: int64(),
    signatureExpirationLedger: uint32(),
    address: ScAddress.schema,
    invocation: SorobanAuthorizedInvocation.schema
  });
  constructor(input) {
    super();
    this.networkId = input.networkId instanceof Hash ? input.networkId : new Hash(input.networkId);
    this.nonce = input.nonce;
    this.signatureExpirationLedger = input.signatureExpirationLedger;
    this.address = input.address;
    this.invocation = input.invocation;
  }
  toXdrObject() {
    return {
      networkId: this.networkId.toXdrObject(),
      nonce: this.nonce,
      signatureExpirationLedger: this.signatureExpirationLedger,
      address: this.address.toXdrObject(),
      invocation: this.invocation.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _HashIdPreimageSorobanAuthorizationWithAddress({
      networkId: Hash.fromXdrObject(wire.networkId),
      nonce: wire.nonce,
      signatureExpirationLedger: wire.signatureExpirationLedger,
      address: ScAddress.fromXdrObject(wire.address),
      invocation: SorobanAuthorizedInvocation.fromXdrObject(wire.invocation)
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/hash-id-preimage.js
var HashIdPreimageBase = class _HashIdPreimageBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _HashIdPreimageBase) {
      throw new TypeError(
        "new xdr.HashIdPreimage(...) is not supported: XDR unions are built from per-variant factories. Call xdr.HashIdPreimage.envelopeTypeOpId(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union(
    "HashIdPreimage",
    {
      switchOn: EnvelopeType.schema,
      cases: [
        case_(
          "envelopeTypeOpId",
          6,
          field("operationId", HashIdPreimageOperationId.schema)
        ),
        case_(
          "envelopeTypePoolRevokeOpId",
          7,
          field("revokeId", HashIdPreimageRevokeId.schema)
        ),
        case_(
          "envelopeTypeContractId",
          8,
          field("contractId", HashIdPreimageContractId.schema)
        ),
        case_(
          "envelopeTypeSorobanAuthorization",
          9,
          field(
            "sorobanAuthorization",
            HashIdPreimageSorobanAuthorization.schema
          )
        ),
        case_(
          "envelopeTypeSorobanAuthorizationWithAddress",
          10,
          field(
            "sorobanAuthorizationWithAddress",
            HashIdPreimageSorobanAuthorizationWithAddress.schema
          )
        )
      ]
    }
  );
  static envelopeTypeOpId(operationId) {
    return new HashIdPreimageOpId(operationId);
  }
  static envelopeTypePoolRevokeOpId(revokeId) {
    return new HashIdPreimagePoolRevokeOpId(revokeId);
  }
  static envelopeTypeContractId(contractId) {
    return new HashIdPreimageContractIdArm(contractId);
  }
  static envelopeTypeSorobanAuthorization(sorobanAuthorization) {
    return new HashIdPreimageSorobanAuthorizationArm(sorobanAuthorization);
  }
  static envelopeTypeSorobanAuthorizationWithAddress(sorobanAuthorizationWithAddress) {
    return new HashIdPreimageSorobanAuthorizationWithAddressArm(
      sorobanAuthorizationWithAddress
    );
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 6:
        return new HashIdPreimageOpId(
          HashIdPreimageOperationId.fromXdrObject(wire.operationId)
        );
      case 7:
        return new HashIdPreimagePoolRevokeOpId(
          HashIdPreimageRevokeId.fromXdrObject(wire.revokeId)
        );
      case 8:
        return new HashIdPreimageContractIdArm(
          HashIdPreimageContractId.fromXdrObject(wire.contractId)
        );
      case 9:
        return new HashIdPreimageSorobanAuthorizationArm(
          HashIdPreimageSorobanAuthorization.fromXdrObject(
            wire.sorobanAuthorization
          )
        );
      case 10:
        return new HashIdPreimageSorobanAuthorizationWithAddressArm(
          HashIdPreimageSorobanAuthorizationWithAddress.fromXdrObject(
            wire.sorobanAuthorizationWithAddress
          )
        );
    }
    throw new XdrError(
      `HashIdPreimage: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete HashIdPreimage variant.
   * Use this instead of `instanceof HashIdPreimage`: the exported `HashIdPreimage` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `HashIdPreimage.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _HashIdPreimageBase;
  }
};
var HashIdPreimageOpId = class extends HashIdPreimageBase {
  type = "envelopeTypeOpId";
  operationId;
  constructor(operationId) {
    super();
    this.operationId = operationId;
  }
  get value() {
    return this.operationId;
  }
  toXdrObject() {
    return { type: 6, operationId: this.operationId.toXdrObject() };
  }
};
var HashIdPreimagePoolRevokeOpId = class extends HashIdPreimageBase {
  type = "envelopeTypePoolRevokeOpId";
  revokeId;
  constructor(revokeId) {
    super();
    this.revokeId = revokeId;
  }
  get value() {
    return this.revokeId;
  }
  toXdrObject() {
    return { type: 7, revokeId: this.revokeId.toXdrObject() };
  }
};
var HashIdPreimageContractIdArm = class extends HashIdPreimageBase {
  type = "envelopeTypeContractId";
  contractId;
  constructor(contractId) {
    super();
    this.contractId = contractId;
  }
  get value() {
    return this.contractId;
  }
  toXdrObject() {
    return { type: 8, contractId: this.contractId.toXdrObject() };
  }
};
var HashIdPreimageSorobanAuthorizationArm = class extends HashIdPreimageBase {
  type = "envelopeTypeSorobanAuthorization";
  sorobanAuthorization;
  constructor(sorobanAuthorization) {
    super();
    this.sorobanAuthorization = sorobanAuthorization;
  }
  get value() {
    return this.sorobanAuthorization;
  }
  toXdrObject() {
    return {
      type: 9,
      sorobanAuthorization: this.sorobanAuthorization.toXdrObject()
    };
  }
};
var HashIdPreimageSorobanAuthorizationWithAddressArm = class extends HashIdPreimageBase {
  type = "envelopeTypeSorobanAuthorizationWithAddress";
  sorobanAuthorizationWithAddress;
  constructor(sorobanAuthorizationWithAddress) {
    super();
    this.sorobanAuthorizationWithAddress = sorobanAuthorizationWithAddress;
  }
  get value() {
    return this.sorobanAuthorizationWithAddress;
  }
  toXdrObject() {
    return {
      type: 10,
      sorobanAuthorizationWithAddress: this.sorobanAuthorizationWithAddress.toXdrObject()
    };
  }
};
var HashIdPreimage = HashIdPreimageBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/transaction-signature-payload-tagged-transaction.js
var TransactionSignaturePayloadTaggedTransactionBase = class _TransactionSignaturePayloadTaggedTransactionBase extends XdrValue {
  constructor() {
    super();
    if (new.target === _TransactionSignaturePayloadTaggedTransactionBase) {
      throw new TypeError(
        "new xdr.TransactionSignaturePayloadTaggedTransaction(...) is not supported: XDR unions are built from per-variant factories. Call xdr.TransactionSignaturePayloadTaggedTransaction.envelopeTypeTx(...) (or another arm factory) instead."
      );
    }
  }
  static schema = union("TransactionSignaturePayloadTaggedTransaction", {
    switchOn: EnvelopeType.schema,
    cases: [
      case_("envelopeTypeTx", 2, field("tx", Transaction$1.schema)),
      case_(
        "envelopeTypeTxFeeBump",
        5,
        field("feeBump", FeeBumpTransaction$1.schema)
      )
    ]
  });
  static envelopeTypeTx(tx) {
    return new TransactionSignaturePayloadTaggedTransactionTx(tx);
  }
  static envelopeTypeTxFeeBump(feeBump) {
    return new TransactionSignaturePayloadTaggedTransactionTxFeeBump(feeBump);
  }
  static fromXdrObject(wire) {
    switch (wire.type) {
      case 2:
        return new TransactionSignaturePayloadTaggedTransactionTx(
          Transaction$1.fromXdrObject(wire.tx)
        );
      case 5:
        return new TransactionSignaturePayloadTaggedTransactionTxFeeBump(
          FeeBumpTransaction$1.fromXdrObject(wire.feeBump)
        );
    }
    throw new XdrError(
      `TransactionSignaturePayloadTaggedTransaction: unknown type ${wire.type}`
    );
  }
  /**
   * Type guard narrowing an unknown value to a concrete TransactionSignaturePayloadTaggedTransaction variant.
   * Use this instead of `instanceof TransactionSignaturePayloadTaggedTransaction`: the exported `TransactionSignaturePayloadTaggedTransaction` value
   * is the abstract base, so `instanceof` narrows to the base (not the
   * variant union) and forces a cast. `TransactionSignaturePayloadTaggedTransaction.is(x)` narrows to the union.
   */
  static is(value) {
    return value instanceof _TransactionSignaturePayloadTaggedTransactionBase;
  }
};
var TransactionSignaturePayloadTaggedTransactionTx = class extends TransactionSignaturePayloadTaggedTransactionBase {
  type = "envelopeTypeTx";
  tx;
  constructor(tx) {
    super();
    this.tx = tx;
  }
  get value() {
    return this.tx;
  }
  toXdrObject() {
    return { type: 2, tx: this.tx.toXdrObject() };
  }
};
var TransactionSignaturePayloadTaggedTransactionTxFeeBump = class extends TransactionSignaturePayloadTaggedTransactionBase {
  type = "envelopeTypeTxFeeBump";
  feeBump;
  constructor(feeBump) {
    super();
    this.feeBump = feeBump;
  }
  get value() {
    return this.feeBump;
  }
  toXdrObject() {
    return { type: 5, feeBump: this.feeBump.toXdrObject() };
  }
};
var TransactionSignaturePayloadTaggedTransaction = TransactionSignaturePayloadTaggedTransactionBase;

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/transaction-signature-payload.js
var TransactionSignaturePayload = class _TransactionSignaturePayload extends XdrValue {
  networkId;
  taggedTransaction;
  static schema = struct(
    "TransactionSignaturePayload",
    {
      networkId: Hash.schema,
      taggedTransaction: TransactionSignaturePayloadTaggedTransaction.schema
    }
  );
  constructor(input) {
    super();
    this.networkId = input.networkId instanceof Hash ? input.networkId : new Hash(input.networkId);
    this.taggedTransaction = input.taggedTransaction;
  }
  toXdrObject() {
    return {
      networkId: this.networkId.toXdrObject(),
      taggedTransaction: this.taggedTransaction.toXdrObject()
    };
  }
  static fromXdrObject(wire) {
    return new _TransactionSignaturePayload({
      networkId: Hash.fromXdrObject(wire.networkId),
      taggedTransaction: TransactionSignaturePayloadTaggedTransaction.fromXdrObject(
        wire.taggedTransaction
      )
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/generated/trust-line-flags.js
var TrustLineFlags = class _TrustLineFlags extends EnumValue {
  static authorizedFlag = new _TrustLineFlags("authorizedFlag", 1);
  static authorizedToMaintainLiabilitiesFlag = new _TrustLineFlags(
    "authorizedToMaintainLiabilitiesFlag",
    2
  );
  static trustlineClawbackEnabledFlag = new _TrustLineFlags(
    "trustlineClawbackEnabledFlag",
    4
  );
  static schema = enumType("TrustLineFlags", {
    authorizedFlag: 1,
    authorizedToMaintainLiabilitiesFlag: 2,
    trustlineClawbackEnabledFlag: 4
  });
  static fromValue(value) {
    return enumFromValue(
      "TrustLineFlags",
      _TrustLineFlags.schema,
      _TrustLineFlags,
      value
    );
  }
  static fromName(name) {
    return enumFromName("TrustLineFlags", _TrustLineFlags, name);
  }
  static fromXdrObject(wire) {
    return _TrustLineFlags.fromValue(wire);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/util.js
function isUnionVariant(value, type) {
  return value.type === type;
}

// node_modules/@stellar/stellar-sdk/lib/esm/xdr/index.js
var Int64 = makeBigIntShim(true, 64);
var Uint64 = makeBigIntShim(false, 64);
var Int32 = makeIntShim(true, 32);
var Uint32 = makeIntShim(false, 32);
function makeBigIntShim(signed, bits) {
  const [min, max] = intRange(signed, bits);
  const name = signed ? `Int${bits}` : `Uint${bits}`;
  function Shim(v) {
    let value;
    if (Array.isArray(v) && v.length === 2) {
      const lo = BigInt.asUintN(32, BigInt(v[0]));
      const hi = BigInt(v[1]);
      const combined = hi << 32n | lo;
      value = signed ? BigInt.asIntN(64, combined) : BigInt.asUintN(64, combined);
    } else {
      value = typeof v === "bigint" ? v : BigInt(v);
    }
    assertBigIntFits(value, signed, bits, name);
    return value;
  }
  Shim.fromXdr = (input, format = "raw") => {
    const bytes = decodeBytes(input, format);
    if (bytes.length !== 8) {
      throw new XdrError(
        `${name}.fromXdr: expected exactly 8 bytes, got ${bytes.length}`
      );
    }
    let value = 0n;
    for (const byte of bytes) {
      value = (value << 8n) + BigInt(byte);
    }
    return signed ? BigInt.asIntN(bits, value) : BigInt.asUintN(bits, value);
  };
  Shim.fromString = (s) => {
    const value = BigInt(s);
    assertBigIntFits(value, signed, bits, name);
    return value;
  };
  Shim.MAX_VALUE = max;
  Shim.MIN_VALUE = min;
  Object.defineProperty(Shim, "name", { value: name });
  return new Proxy(Shim, {
    construct(_target, args) {
      Shim(args[0]);
      throw new TypeError(
        `new xdr.${name}(...) is not supported: XDR ${name.toLowerCase()} values are native bigints. Call xdr.${name}(value) (no \`new\`) or pass a bigint literal instead.`
      );
    }
  });
}
function makeIntShim(signed, bits) {
  const max = signed ? 2 ** (bits - 1) - 1 : 2 ** bits - 1;
  const min = signed ? -2147483648 : 0;
  const name = signed ? `Int${bits}` : `Uint${bits}`;
  function Shim(v) {
    const value = typeof v === "number" ? v : Number(v);
    assertIntFits(value, signed, bits, name);
    return value;
  }
  Shim.fromXdr = (input, format = "raw") => {
    const bytes = decodeBytes(input, format);
    if (bytes.length !== 4) {
      throw new XdrError(
        `${name}.fromXdr: expected exactly 4 bytes, got ${bytes.length}`
      );
    }
    const value = bytes[0] << 24 | bytes[1] << 16 | bytes[2] << 8 | bytes[3];
    return signed ? value : value >>> 0;
  };
  Shim.fromString = (s) => {
    const value = Number(s);
    assertIntFits(value, signed, bits, name);
    return value;
  };
  Shim.MAX_VALUE = max;
  Shim.MIN_VALUE = min;
  Object.defineProperty(Shim, "name", { value: name });
  return new Proxy(Shim, {
    construct(_target, args) {
      Shim(args[0]);
      throw new TypeError(
        `new xdr.${name}(...) is not supported: XDR ${name.toLowerCase()} values are native numbers. Call xdr.${name}(value) (no \`new\`) or pass a number literal instead.`
      );
    }
  });
}

// node_modules/@noble/hashes/_u64.js
var fromNumH = (n) => n / 2 ** 32 | 0;
var fromNumL = (n) => n >>> 0;
function setU64FromNum(view, byteOffset, n, isLE2) {
  const h = fromNumH(n);
  const l = fromNumL(n);
  view.setUint32(byteOffset, isLE2 ? l : h, isLE2);
  view.setUint32(byteOffset + 4, isLE2 ? h : l, isLE2);
}

// node_modules/@noble/hashes/utils.js
function isBytes(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array" && "BYTES_PER_ELEMENT" in a && a.BYTES_PER_ELEMENT === 1;
}
var atitle = (title) => title ? `"${title}" ` : "";
function anumber(n, title = "") {
  if (typeof n !== "number")
    throw new TypeError(atitle(title) + "expected number, got " + typeof n);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError(atitle(title) + "expected integer >= 0, got " + n);
  return n;
}
function abool(value, title = "") {
  if (typeof value !== "boolean")
    throw new TypeError(atitle(title) + "expected boolean, got type=" + typeof value);
  return value;
}
function abytes(value, length, title = "") {
  if (isBytes(value) && (length === void 0 || value.length === length))
    return value;
  if (length !== void 0)
    anumber(length, "length");
  const bytes = isBytes(value);
  const ofLen = length !== void 0 ? ` of length ${length}` : "";
  const got = bytes ? `length=${value.length}` : `type=${typeof value}`;
  const message = atitle(title) + "expected Uint8Array" + ofLen + ", got " + got;
  if (!bytes)
    throw new TypeError(message);
  throw new RangeError(message);
}
function aexists(instance, checkFinished = true) {
  if (checkFinished !== true && checkFinished !== false)
    throw new TypeError('"checkFinished" expected boolean, got type=' + typeof checkFinished);
  if (instance.destroyed)
    throw new Error("hash was destroyed");
  if (checkFinished && instance.finished)
    throw new Error("digest() was already called");
}
function aoutput(out, instance) {
  abytes(out, void 0, "output");
  const min = instance.outputLen;
  if (!(out.length >= min)) {
    throw new RangeError('"output" expected length >= ' + min);
  }
}
function clean(...arrays) {
  for (let i = 0; i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
function createView(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
function _wrapShortHash(stateful, maxLen, direct, onlyDefaultOpts = false) {
  const U8_PROTOTYPE = Uint8Array.prototype;
  const GET_PROTOTYPE = Object.getPrototypeOf;
  const IS_VIEW = ArrayBuffer.isView;
  const HAS_OWN = Object.prototype.hasOwnProperty;
  const GET_TAG = Object.getOwnPropertyDescriptor(GET_PROTOTYPE(U8_PROTOTYPE), Symbol.toStringTag).get;
  const oneShot = (msg, opts) => (
    // These intrinsic checks cannot invoke input-controlled code: Proxies fail isView before
    // getPrototypeOf, while subclasses, Buffer, cross-realm views, and forged metadata stay on the
    // stateful path. Passing all checks guarantees a plain Uint8Array, so abytes(msg) is skipped.
    onlyDefaultOpts && opts !== void 0 || !IS_VIEW(msg) || GET_PROTOTYPE(msg) !== U8_PROTOTYPE || GET_TAG.call(msg) !== "Uint8Array" || HAS_OWN.call(msg, "length") || HAS_OWN.call(msg, "buffer") || HAS_OWN.call(msg, "byteOffset") || HAS_OWN.call(msg, "byteLength") || msg.length > maxLen ? stateful(msg, opts) : direct(msg, msg.length)
  );
  return Object.freeze(Object.assign(oneShot, stateful));
}
function _initHasher(hashC, hashCons, info) {
  const tmp = hashCons(void 0);
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.canXOF = tmp.canXOF;
  hashC.create = (opts) => hashCons(opts);
  if (info)
    Object.assign(hashC, info);
  return Object.freeze(hashC);
}
function _createHasher(hashCons, info) {
  const hashC = (msg, opts) => {
    const h = hashCons(opts);
    try {
      return h.update(msg).digest();
    } catch (error) {
      h.destroy();
      throw error;
    }
  };
  return _initHasher(hashC, hashCons, info);
}
var oidNist = (suffix) => ({
  // Current NIST hashAlgs suffixes used here fit in one DER subidentifier octet.
  // Larger suffix values would need base-128 OID encoding and a different length byte.
  oid: Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2, suffix])
});

// node_modules/@noble/hashes/_md.js
var HashMD = class {
  blockLen;
  outputLen;
  canXOF = false;
  padOffset;
  isLE;
  // For partial updates less than block size
  buffer;
  view;
  finished = false;
  length = 0;
  pos = 0;
  destroyed = false;
  constructor(blockLen, outputLen, padOffset, isLE2) {
    anumber(blockLen, "blockLen");
    anumber(outputLen, "outputLen");
    anumber(padOffset, "padOffset");
    abool(isLE2, "isLE");
    this.blockLen = blockLen;
    this.outputLen = outputLen;
    this.padOffset = padOffset;
    this.isLE = isLE2;
    this.buffer = new Uint8Array(blockLen);
    this.view = createView(this.buffer);
  }
  update(data) {
    aexists(this);
    abytes(data);
    const { view, buffer, blockLen } = this;
    const len = data.length;
    let processed = false;
    for (let pos = 0; pos < len; ) {
      const take = Math.min(blockLen - this.pos, len - pos);
      if (take === blockLen) {
        if (len - pos < 2 * blockLen && data.byteLength - pos >= blockLen) {
          buffer.set(len === blockLen ? data : data.subarray(pos, pos + blockLen));
          this.process(view, 0);
          buffer.fill(0);
          pos += blockLen;
          processed = true;
          continue;
        }
        const dataView = createView(data);
        for (; blockLen <= len - pos; pos += blockLen)
          this.process(dataView, pos);
        processed = true;
        continue;
      }
      buffer.set(pos === 0 && take === len ? data : data.subarray(pos, pos + take), this.pos);
      this.pos += take;
      pos += take;
      if (this.pos === blockLen) {
        this.process(view, 0);
        this.pos = 0;
        processed = true;
      }
    }
    this.length += data.length;
    if (processed)
      this.roundClean();
    return this;
  }
  digestInto(out) {
    aexists(this);
    aoutput(out, this);
    this.finished = true;
    const { buffer, view, blockLen, isLE: isLE2 } = this;
    let { pos } = this;
    buffer[pos++] = 128;
    buffer.fill(0, pos);
    if (this.padOffset > blockLen - pos) {
      this.process(view, 0);
      buffer.fill(0);
    }
    setU64FromNum(view, blockLen - 8, this.length * 8, isLE2);
    this.process(view, 0);
    this.roundClean();
    const len = this.outputLen;
    const outLen = len / 4;
    const state = this.get();
    if (len % 4 || outLen > state.length)
      throw new Error("invalid outputLen");
    for (let i = 0, p = 0; i < outLen; i++, p += 4) {
      const w = state[i];
      if (isLE2) {
        out[p] = w;
        out[p + 1] = w >>> 8;
        out[p + 2] = w >>> 16;
        out[p + 3] = w >>> 24;
      } else {
        out[p] = w >>> 24;
        out[p + 1] = w >>> 16;
        out[p + 2] = w >>> 8;
        out[p + 3] = w;
      }
    }
  }
  digest() {
    const { buffer, outputLen } = this;
    this.digestInto(buffer);
    const res = buffer.slice(0, outputLen);
    this.destroy();
    return res;
  }
  _cloneIntoMeta(to) {
    const { buffer, length, finished, destroyed, pos } = this;
    to.destroyed = destroyed;
    to.finished = finished;
    to.length = length;
    to.pos = pos;
    if (pos)
      to.buffer.set(buffer);
    return to;
  }
  clone() {
    return this._cloneInto();
  }
};
function _primeRoots(out, fn, check) {
  let h = 0;
  for (let p = 2, i = 0; i < out.length; p++) {
    let d = 2;
    while (p % d)
      d++;
    if (d === p) {
      const w = fn(p) % 1 * 2 ** 32 | 0;
      out[i++] = w;
      h = (h << 5) - h + w | 0;
    }
  }
  if (h !== check)
    throw new Error("invalid SHA2 constants");
  return out;
}
var SHA256_IV = /* @__PURE__ */ _primeRoots(
  /* @__PURE__ */ new Uint32Array(8),
  Math.sqrt,
  -1516613119
);
var SHA512_IV = /* @__PURE__ */ Uint32Array.from([
  1779033703,
  4089235720,
  3144134277,
  2227873595,
  1013904242,
  4271175723,
  2773480762,
  1595750129,
  1359893119,
  2917565137,
  2600822924,
  725511199,
  528734635,
  4215389547,
  1541459225,
  327033209
]);

// node_modules/@noble/hashes/sha2.js
var SHA256_K = /* @__PURE__ */ _primeRoots(
  /* @__PURE__ */ new Int32Array(64),
  Math.cbrt,
  -366505483
);
var SHA256_W = /* @__PURE__ */ new Int32Array(/* @__PURE__ */ new ArrayBuffer(64));
var sha256OneShotBusy = false;
function setBig32(out, pos, word) {
  out[pos] = word >>> 24;
  out[pos + 1] = word >>> 16;
  out[pos + 2] = word >>> 8;
  out[pos + 3] = word;
}
var SHA256_S = /* @__PURE__ */ new Int32Array(8);
function sha256Compress(S, W) {
  let A = S[0], B = S[1], C = S[2], D = S[3], E = S[4], F = S[5], G2 = S[6], H = S[7];
  let T1 = 0, T2 = 0;
  for (let i = 0; i < 64; i += 2) {
    const j = i & 15;
    let w0 = W[j];
    if (i >= 16) {
      const W15 = W[j + 1 & 15], W2 = W[j + 14 & 15];
      w0 = (w0 + ((W15 >>> 7 | W15 << 25) ^ (W15 >>> 18 | W15 << 14) ^ W15 >>> 3) | 0) + (W[j + 9 & 15] + ((W2 >>> 17 | W2 << 15) ^ (W2 >>> 19 | W2 << 13) ^ W2 >>> 10) | 0) | 0;
      W[j] = w0;
    }
    T1 = ((H + SHA256_K[i] | 0) + w0 | 0) + (G2 ^ E & (F ^ G2)) | 0;
    T1 = T1 + ((E >>> 6 | E << 26) ^ (E >>> 11 | E << 21) ^ (E >>> 25 | E << 7)) | 0;
    T2 = ((A >>> 2 | A << 30) ^ (A >>> 13 | A << 19) ^ (A >>> 22 | A << 10)) + (A & B ^ C & (A ^ B)) | 0;
    H = G2;
    G2 = F;
    F = E;
    E = D + T1 | 0;
    D = C;
    C = B;
    B = A;
    A = T1 + T2 | 0;
    const j1 = i + 1 & 15;
    let w1 = W[j1];
    if (i >= 16) {
      const W15 = W[j1 + 1 & 15], W2 = W[j1 + 14 & 15];
      w1 = (w1 + ((W15 >>> 7 | W15 << 25) ^ (W15 >>> 18 | W15 << 14) ^ W15 >>> 3) | 0) + (W[j1 + 9 & 15] + ((W2 >>> 17 | W2 << 15) ^ (W2 >>> 19 | W2 << 13) ^ W2 >>> 10) | 0) | 0;
      W[j1] = w1;
    }
    T1 = ((H + SHA256_K[i + 1] | 0) + w1 | 0) + (G2 ^ E & (F ^ G2)) | 0;
    T1 = T1 + ((E >>> 6 | E << 26) ^ (E >>> 11 | E << 21) ^ (E >>> 25 | E << 7)) | 0;
    T2 = ((A >>> 2 | A << 30) ^ (A >>> 13 | A << 19) ^ (A >>> 22 | A << 10)) + (A & B ^ C & (A ^ B)) | 0;
    H = G2;
    G2 = F;
    F = E;
    E = D + T1 | 0;
    D = C;
    C = B;
    B = A;
    A = T1 + T2 | 0;
  }
  S[0] = A + S[0] | 0;
  S[1] = B + S[1] | 0;
  S[2] = C + S[2] | 0;
  S[3] = D + S[3] | 0;
  S[4] = E + S[4] | 0;
  S[5] = F + S[5] | 0;
  S[6] = G2 + S[6] | 0;
  S[7] = H + S[7] | 0;
}
function sha256OneShotCore(input, len, IV, outputLen, W, S) {
  S.set(IV);
  for (let start = 0; ; start += 64) {
    const blockLen = Math.min(64, Math.max(0, len - start));
    let pos = 0;
    for (; pos + 4 <= blockLen; pos += 4) {
      const offset = start + pos;
      W[pos >>> 2] = input[offset] << 24 | input[offset + 1] << 16 | input[offset + 2] << 8 | input[offset + 3];
    }
    for (let i = pos >>> 2; i < 16; i++)
      W[i] = 0;
    let word = 0;
    let shift = 24;
    for (; pos < blockLen; pos++, shift -= 8)
      word |= input[start + pos] << shift;
    if (len >= start && blockLen < 64)
      W[pos >>> 2] = word | 128 << shift;
    const last = len - start < 56;
    if (last)
      W[15] = len * 8;
    sha256Compress(S, W);
    if (last)
      break;
  }
  const out = new Uint8Array(outputLen);
  for (let pos = 0; pos < outputLen; pos += 4)
    setBig32(out, pos, S[pos >>> 2]);
  return out;
}
function sha256HashOneShot(input, len, IV, outputLen) {
  const shared = !sha256OneShotBusy;
  const W = shared ? SHA256_W : new Int32Array(16);
  const S = shared ? SHA256_S : new Int32Array(8);
  if (shared)
    sha256OneShotBusy = true;
  try {
    return sha256OneShotCore(input, len, IV, outputLen, W, S);
  } finally {
    for (let i = 0; i < 16; i++)
      W[i] = 0;
    for (let i = 0; i < 8; i++)
      S[i] = 0;
    if (shared)
      sha256OneShotBusy = false;
  }
}
function sha256Wrap(stateful, IV) {
  const outputLen = stateful.outputLen;
  return _wrapShortHash(stateful, 119, (input, len) => sha256HashOneShot(input, len, IV, outputLen));
}
var SHA2_32B = class extends HashMD {
  // Chaining value in one Int32Array(8), updated in place by the shared sha256Compress().
  S;
  constructor(outputLen, IV) {
    super(64, outputLen, 8, false);
    const S = new Int32Array(8);
    S.set(IV);
    this.S = S;
  }
  get() {
    return this.S;
  }
  _cloneInto(to) {
    (to ||= new this.constructor()).S.set(this.S);
    return this._cloneIntoMeta(to);
  }
  process(view, offset) {
    for (let i = 0; i < 16; i++, offset += 4)
      SHA256_W[i] = view.getInt32(offset, false);
    sha256Compress(this.S, SHA256_W);
  }
  roundClean() {
    for (let i = 0; i < 16; i++)
      SHA256_W[i] = 0;
  }
  destroy() {
    this.destroyed = true;
    this.buffer.fill(0);
    for (let i = 0; i < 8; i++)
      this.S[i] = 0;
  }
};
var _SHA256 = class extends SHA2_32B {
  constructor() {
    super(32, SHA256_IV);
  }
};
var SHA512_K = /* @__PURE__ */ (() => {
  const K = new Uint32Array(160);
  const big = BigInt;
  const _2n = big(2);
  const _3n = big(3);
  const _2_32n = big(2 ** 32);
  for (let p = 2, i = 0; i < 160; p++) {
    let d = 2;
    while (p % d)
      d++;
    if (d < p)
      continue;
    const n = big(p) << big(192);
    let y = big(Math.ceil(Math.cbrt(p) * 2 ** 40)) << big(24);
    let x;
    do {
      x = y;
      y = (_2n * x + n / (x * x)) / _3n;
    } while (y < x);
    K[i++] = Number(x / _2_32n);
    K[i++] = Number(x % _2_32n);
  }
  return K;
})();
var SHA512_W_H = /* @__PURE__ */ new Uint32Array(16);
var SHA512_W_L = /* @__PURE__ */ new Uint32Array(16);
var SHA512_S = /* @__PURE__ */ new Int32Array(16);
var sha512OneShotBusy = false;
function sha512Compress(S, Wh, Wl) {
  let Ah = S[0] | 0;
  let Al = S[1] | 0;
  let Bh = S[2] | 0;
  let Bl = S[3] | 0;
  let Ch = S[4] | 0;
  let Cl = S[5] | 0;
  let Dh = S[6] | 0;
  let Dl = S[7] | 0;
  let Eh = S[8] | 0;
  let El = S[9] | 0;
  let Fh = S[10] | 0;
  let Fl = S[11] | 0;
  let Gh = S[12] | 0;
  let Gl = S[13] | 0;
  let Hh = S[14] | 0;
  let Hl = S[15] | 0;
  for (let i = 0; i < 80; i++) {
    const j = i & 15;
    if (i >= 16) {
      const xh = Wh[j + 1 & 15];
      const xl = Wl[j + 1 & 15];
      const yh = Wh[j + 14 & 15];
      const yl = Wl[j + 14 & 15];
      const s0h = xh >>> 1 ^ xl << 31 ^ xh >>> 8 ^ xl << 24 ^ xh >>> 7;
      const s0l = xh << 31 ^ xl >>> 1 ^ xh << 24 ^ xl >>> 8 ^ xh << 25 ^ xl >>> 7;
      const s1h = yh >>> 19 ^ yl << 13 ^ yh << 3 ^ yl >>> 29 ^ yh >>> 6;
      const s1l = yh << 13 ^ yl >>> 19 ^ yh >>> 29 ^ yl << 3 ^ yh << 26 ^ yl >>> 6;
      const lo = Wl[j + 9 & 15] + Wl[j] + (s0l >>> 0) + (s1l >>> 0);
      Wh[j] = Wh[j + 9 & 15] + Wh[j] + s0h + s1h + (lo / 2 ** 32 | 0);
      Wl[j] = lo;
    }
    const S1h = Eh >>> 14 ^ El << 18 ^ Eh >>> 18 ^ El << 14 ^ Eh << 23 ^ El >>> 9;
    const S1l = Eh << 18 ^ El >>> 14 ^ Eh << 14 ^ El >>> 18 ^ Eh >>> 9 ^ El << 23;
    const t1l = (Hl >>> 0) + SHA512_K[2 * i + 1] + Wl[j] + ((Gl ^ El & (Fl ^ Gl)) >>> 0) + (S1l >>> 0);
    const T1h = Hh + SHA512_K[2 * i] + Wh[j] + (Gh ^ Eh & (Fh ^ Gh)) + S1h;
    const S0h = Ah >>> 28 ^ Al << 4 ^ Ah << 30 ^ Al >>> 2 ^ Ah << 25 ^ Al >>> 7;
    const S0l = Ah << 4 ^ Al >>> 28 ^ Ah >>> 2 ^ Al << 30 ^ Ah >>> 7 ^ Al << 25;
    const MAJh = Ah & Bh ^ Ch & (Ah ^ Bh);
    const MAJl = Al & Bl ^ Cl & (Al ^ Bl);
    Hh = Gh;
    Hl = Gl;
    Gh = Fh;
    Gl = Fl;
    Fh = Eh;
    Fl = El;
    const el = (Dl >>> 0) + t1l;
    Eh = Dh + T1h + (el / 2 ** 32 | 0) | 0;
    El = el | 0;
    Dh = Ch;
    Dl = Cl;
    Ch = Bh;
    Cl = Bl;
    Bh = Ah;
    Bl = Al;
    const al = t1l + (S0l >>> 0) + (MAJl >>> 0);
    Ah = T1h + S0h + MAJh + (al / 2 ** 32 | 0) | 0;
    Al = al | 0;
  }
  let l = (S[1] >>> 0) + (Al >>> 0);
  S[0] += Ah + (l / 2 ** 32 | 0);
  S[1] = l;
  l = (S[3] >>> 0) + (Bl >>> 0);
  S[2] += Bh + (l / 2 ** 32 | 0);
  S[3] = l;
  l = (S[5] >>> 0) + (Cl >>> 0);
  S[4] += Ch + (l / 2 ** 32 | 0);
  S[5] = l;
  l = (S[7] >>> 0) + (Dl >>> 0);
  S[6] += Dh + (l / 2 ** 32 | 0);
  S[7] = l;
  l = (S[9] >>> 0) + (El >>> 0);
  S[8] += Eh + (l / 2 ** 32 | 0);
  S[9] = l;
  l = (S[11] >>> 0) + (Fl >>> 0);
  S[10] += Fh + (l / 2 ** 32 | 0);
  S[11] = l;
  l = (S[13] >>> 0) + (Gl >>> 0);
  S[12] += Gh + (l / 2 ** 32 | 0);
  S[13] = l;
  l = (S[15] >>> 0) + (Hl >>> 0);
  S[14] += Hh + (l / 2 ** 32 | 0);
  S[15] = l;
}
function sha512PaddedWord(input, len, pos) {
  if (pos + 4 <= len)
    return input[pos] << 24 | input[pos + 1] << 16 | input[pos + 2] << 8 | input[pos + 3];
  let word = 0;
  for (let k = 0; k < 4 && pos + k <= len; k++)
    word |= (pos + k < len ? input[pos + k] : 128) << 24 - 8 * k;
  return word;
}
function sha512OneShotCore(input, len, IV, outputLen, S, Wh, Wl) {
  S.set(IV);
  const end = len < 112 ? 128 : 256;
  for (let block = 0; block < end; block += 128) {
    for (let i = 0; i < 16; i++) {
      Wh[i] = sha512PaddedWord(input, len, block + i * 8);
      Wl[i] = sha512PaddedWord(input, len, block + i * 8 + 4);
    }
    if (block + 128 === end)
      Wl[15] = len * 8;
    sha512Compress(S, Wh, Wl);
  }
  const out = new Uint8Array(outputLen);
  for (let pos = 0; pos < outputLen; pos += 4)
    setBig32(out, pos, S[pos >>> 2]);
  return out;
}
function sha512HashOneShot(input, len, IV, outputLen) {
  const shared = !sha512OneShotBusy;
  const S = shared ? SHA512_S : new Int32Array(16);
  const Wh = shared ? SHA512_W_H : new Uint32Array(16);
  const Wl = shared ? SHA512_W_L : new Uint32Array(16);
  if (shared)
    sha512OneShotBusy = true;
  try {
    return sha512OneShotCore(input, len, IV, outputLen, S, Wh, Wl);
  } finally {
    clean(S, Wh, Wl);
    if (shared)
      sha512OneShotBusy = false;
  }
}
function sha512Wrap(stateful, IV) {
  const outputLen = stateful.outputLen;
  return _wrapShortHash(stateful, 239, (input, len) => sha512HashOneShot(input, len, IV, outputLen));
}
var SHA2_64B = class extends HashMD {
  // Chaining value as sixteen high/low u32 halves: Ah, Al, Bh, Bl, ..., Hh, Hl. The shared
  // compressor updates it in place, so `process()` copies no state in or out. Int32Array matches
  // the compressor's other callers (one element type at every call site).
  S;
  constructor(outputLen, IV) {
    super(128, outputLen, 16, false);
    this.S = new Int32Array(IV);
  }
  get() {
    return this.S;
  }
  _cloneInto(to) {
    (to ||= new this.constructor()).S.set(this.S);
    return this._cloneIntoMeta(to);
  }
  process(view, offset) {
    for (let i = 0; i < 16; i++, offset += 8) {
      SHA512_W_H[i] = view.getUint32(offset);
      SHA512_W_L[i] = view.getUint32(offset + 4);
    }
    sha512Compress(this.S, SHA512_W_H, SHA512_W_L);
  }
  roundClean() {
    clean(SHA512_W_H, SHA512_W_L);
  }
  destroy() {
    this.destroyed = true;
    clean(this.buffer, this.S);
  }
};
var _SHA512 = class extends SHA2_64B {
  constructor() {
    super(64, SHA512_IV);
  }
};
var sha256 = /* @__PURE__ */ sha256Wrap(
  /* @__PURE__ */ _createHasher(() => new _SHA256(), /* @__PURE__ */ oidNist(1)),
  SHA256_IV
);
var sha512 = /* @__PURE__ */ sha512Wrap(
  /* @__PURE__ */ _createHasher(() => new _SHA512(), /* @__PURE__ */ oidNist(3)),
  SHA512_IV
);

// node_modules/@stellar/stellar-sdk/lib/esm/base/hashing.js
function hash(data) {
  const bytes = typeof data === "string" ? stringToUint8Array(data) : data;
  return sha256(bytes);
}

// node_modules/@noble/ed25519/index.js
/*! noble-ed25519 - MIT License (c) 2019 Paul Miller (paulmillr.com) */
var freeze = Object.freeze;
var P = 0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffedn;
var N = 0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3edn;
var _d = 0x52036cee2b6ffe738cc740797779e89800700a4d4141d8ab75eb4dca135978a3n;
var Gx = 0x216936d3cd6e53fec0a4e231fdd6dc5c692cc7609525a7b2c9562d608f25d51an;
var Gy = 0x6666666666666666666666666666666666666666666666666666666666666658n;
var _a = P - 1n;
var ed25519_CURVE = freeze({
  p: P,
  n: N,
  h: 8n,
  a: _a,
  d: _d,
  Gx,
  Gy
});
var LEN = 32;
var isBytes2 = (a) => {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array" && a.BYTES_PER_ELEMENT === 1;
};
var abytes2 = (value, length, title = "") => {
  if (isBytes2(value) && (length === void 0 || value.length === length))
    return value;
  const bytes = isBytes2(value);
  const ofLen = length !== void 0 ? ` of length ${length}` : "";
  const got = bytes ? `length=${value.length}` : `type=${typeof value}`;
  const message = (title ? `"${title}" ` : "") + "expected Uint8Array" + ofLen + ", got " + got;
  if (!bytes)
    throw new TypeError(message);
  throw new RangeError(message);
};
var snapshotBytes = (value, title = "", length) => Uint8Array.from(abytes2(value, length, title));
var padh = (n, pad) => n.toString(16).padStart(pad, "0");
var hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => padh(i, 2));
var bytesToHex = (bytes) => {
  const batch = [];
  let hex = "";
  for (const byte of abytes2(bytes)) {
    batch.push(hexes[byte]);
    if (batch.length === 4096) {
      hex += batch.join("");
      batch.length = 0;
    }
  }
  return hex + batch.join("");
};
var hexToBytes = (hex) => {
  const e = "hex invalid";
  if (typeof hex !== "string")
    throw new TypeError(e);
  if (hex.length % 2 || !/^[\da-f]*$/i.test(hex))
    throw new RangeError(e);
  const array2 = new Uint8Array(hex.length / 2);
  for (let ai = 0, hi = 0; ai < array2.length; ai++, hi += 2) {
    const n1 = hex.charCodeAt(hi);
    const n2 = hex.charCodeAt(hi + 1);
    array2[ai] = ((n1 & 15) + (n1 >> 6) * 9) * 16 + (n2 & 15) + (n2 >> 6) * 9;
  }
  return array2;
};
var concatBytes = (...arrays) => {
  let sum = 0;
  for (const a of arrays)
    sum += abytes2(a).length;
  const res = new Uint8Array(sum);
  let pad = 0;
  for (const a of arrays) {
    res.set(a, pad);
    pad += a.length;
  }
  return res;
};
var randomBytes = (len = LEN) => {
  if (typeof len !== "number")
    throw new TypeError('"len" expected number, got ' + typeof len);
  if (!Number.isSafeInteger(len) || len < 0)
    throw new RangeError('"len" expected non-negative safe integer, got ' + len);
  const c = globalThis?.crypto;
  if (typeof c?.getRandomValues !== "function")
    throw new Error("crypto.getRandomValues must be defined, consider polyfill");
  return c.getRandomValues(new Uint8Array(len));
};
var arange = (n, min, max, msg = "bad number: out of range") => {
  if (typeof n !== "bigint")
    throw new TypeError(msg);
  if (min <= n && n < max)
    return n;
  throw new RangeError(msg);
};
var abool2 = (value, title) => {
  if (typeof value !== "boolean")
    throw new TypeError(`"${title}" expected boolean, got type=${typeof value}`);
  return value;
};
var mod = (a, b = P) => {
  if (typeof a !== "bigint" || typeof b !== "bigint")
    throw new TypeError("mod: expected bigint");
  return (a %= b) >= 0n ? a : b + a;
};
var P_MASK = (1n << 255n) - 1n;
var modP = (num) => {
  if (num < 0n)
    throw new RangeError("negative coordinate");
  let r = (num >> 255n) * 19n + (num & P_MASK);
  r = (r >> 255n) * 19n + (r & P_MASK);
  return r % P;
};
var modN = (a) => mod(a, N);
var invert = (number, modulo) => {
  if (number === 0n)
    throw new Error("invert: expected non-zero number");
  if (modulo <= 1n)
    throw new Error("invert: expected modulus > 1, got " + modulo);
  let a = mod(number, modulo);
  let b = modulo;
  let x = 0n, u = 1n;
  while (a !== 0n) {
    const q = b / a;
    const r = b - a * q;
    const m = x - u * q;
    b = a, a = r, x = u, u = m;
  }
  const gcd = b;
  if (gcd !== 1n)
    throw new Error("invert: does not exist");
  return mod(x, modulo);
};
var _hash = (name) => {
  const fn = hashes[name];
  if (typeof fn !== "function")
    throw new Error("hashes." + name + " not set");
  return fn;
};
var callHash = (...m) => abytes2(_hash("sha512")(concatBytes(...m)), 64, "digest");
var callHashAsync = async (...m) => abytes2(await _hash("sha512Async")(concatBytes(...m)), 64, "digest");
var apoint = (p) => {
  if (p instanceof Point)
    return p;
  throw new TypeError("Point expected");
};
var B256 = 2n ** 256n;
var TWO_P = 2n * P;
var Point = class _Point {
  static BASE;
  static ZERO;
  X;
  Y;
  Z;
  T;
  // The constructor checks coordinate bounds and that Z is invertible. Use assertValidity()
  // to check the curve equation and the relation between the extended coordinates.
  constructor(X, Y, Z, T) {
    const max = B256;
    this.X = arange(X, 0n, max);
    this.Y = arange(Y, 0n, max);
    this.Z = arange(Z, 1n, max);
    if (Z === P || Z === TWO_P)
      throw new RangeError("bad point: projective Z is zero modulo p");
    this.T = arange(T, 0n, max);
    freeze(this);
  }
  static CURVE() {
    return ed25519_CURVE;
  }
  static fromAffine(p) {
    return new _Point(p.x, p.y, 1n, modP(p.x * p.y));
  }
  /** RFC8032 5.1.3: Uint8Array to Point. */
  static fromBytes(bytes, zip215 = false) {
    const normed = snapshotBytes(bytes, "point", LEN);
    abool2(zip215, "zip215");
    const lastByte = normed[31];
    normed[31] = lastByte & ~128;
    const y = bytesToNumberLE(normed);
    if (!zip215)
      arange(y, 0n, P);
    const y2 = modP(y * y);
    const u = mod(y2 - 1n);
    const v = modP(_d * y2 + 1n);
    let { isValid: isValid2, value: x } = uvRatio(u, v);
    if (!isValid2)
      throw new Error("bad point: y not sqrt");
    const isLastByteOdd = !!(lastByte & 128);
    if (!zip215 && x === 0n && isLastByteOdd)
      throw new Error("bad point: x==0, isLastByteOdd");
    if (isLastByteOdd !== !!(x & 1n))
      x = mod(-x);
    return new _Point(x, y, 1n, modP(x * y));
  }
  static fromHex(hex, zip215) {
    return _Point.fromBytes(hexToBytes(hex), zip215);
  }
  get x() {
    return this.toAffine().x;
  }
  get y() {
    return this.toAffine().y;
  }
  /** Checks if the point is valid and on-curve. */
  assertValidity() {
    const a = _a;
    const d = _d;
    const p = this;
    if (p.is0())
      throw new Error("bad point: ZERO");
    const { X, Y, Z, T } = p;
    const X2 = modP(X * X);
    const Y2 = modP(Y * Y);
    const Z2 = modP(Z * Z);
    const Z4 = modP(Z2 * Z2);
    const aX2 = modP(X2 * a);
    const left = modP(Z2 * (aX2 + Y2));
    const right = mod(Z4 + modP(d * modP(X2 * Y2)));
    if (left !== right)
      throw new Error("bad point: equation left != right (1)");
    const XY = modP(X * Y);
    const ZT = modP(Z * T);
    if (XY !== ZT)
      throw new Error("bad point: equation left != right (2)");
    return this;
  }
  /** Equality check: compare points P&Q. */
  equals(other) {
    const { X: X1, Y: Y1, Z: Z1 } = this;
    const { X: X2, Y: Y2, Z: Z2 } = apoint(other);
    return modP(X1 * Z2) === modP(X2 * Z1) && modP(Y1 * Z2) === modP(Y2 * Z1);
  }
  is0() {
    return this.equals(I);
  }
  /** Flip point over y coordinate. */
  negate() {
    return new _Point(mod(-this.X), this.Y, this.Z, mod(-this.T));
  }
  /** Point doubling. Complete formula. Cost: `4M + 4S + 1*a + 6add + 1*2`. */
  double() {
    const { X: X1, Y: Y1, Z: Z1 } = this;
    const a = _a;
    const A = modP(X1 * X1);
    const B = modP(Y1 * Y1);
    const C = modP(2n * Z1 * Z1);
    const D = modP(a * A);
    const x1y1 = mod(X1 + Y1);
    const E = mod(modP(x1y1 * x1y1) - A - B);
    const G2 = mod(D + B);
    const F = mod(G2 - C);
    const H = mod(D - B);
    const X3 = modP(E * F);
    const Y3 = modP(G2 * H);
    const T3 = modP(E * H);
    const Z3 = modP(F * G2);
    return new _Point(X3, Y3, Z3, T3);
  }
  /** Point addition. Complete formula. Cost: `9M + 1*a + 1*d + 7add`. */
  add(other) {
    const { X: X1, Y: Y1, Z: Z1, T: T1 } = this;
    const { X: X2, Y: Y2, Z: Z2, T: T2 } = apoint(other);
    const a = _a;
    const d = _d;
    const A = modP(X1 * X2);
    const B = modP(Y1 * Y2);
    const C = modP(modP(T1 * d) * T2);
    const D = modP(Z1 * Z2);
    const E = mod(modP(mod(X1 + Y1) * mod(X2 + Y2)) - A - B);
    const F = mod(D - C);
    const G2 = mod(D + C);
    const H = mod(B - modP(a * A));
    const X3 = modP(E * F);
    const Y3 = modP(G2 * H);
    const T3 = modP(E * H);
    const Z3 = modP(F * G2);
    return new _Point(X3, Y3, Z3, T3);
  }
  subtract(other) {
    return this.add(apoint(other).negate());
  }
  /**
   * Point-by-scalar multiplication. Safe mode requires `1 <= n < CURVE.n`.
   * Unsafe mode additionally permits `n = 0` and returns the identity point for that case.
   * Uses {@link wNAF} for base point.
   * Uses fake point to mitigate side-channel leakage.
   * @param n - scalar by which point is multiplied
   * @param safe - safe mode guards against timing attacks; unsafe mode is faster
   */
  multiply(n, safe = true) {
    abool2(safe, "safe");
    if (!safe && n === 0n)
      return I;
    arange(n, 1n, N);
    if (!safe && this.is0())
      return I;
    if (n === 1n)
      return this;
    if (this.equals(G))
      return wNAF(n).p;
    let p = I;
    let f = G;
    let d = this;
    for (let i = 0; safe ? i < 256 : n > 0n; i++) {
      if (n & 1n)
        p = p.add(d);
      else if (safe)
        f = f.add(d);
      d = d.double();
      n >>= 1n;
    }
    return p;
  }
  multiplyUnsafe(scalar) {
    return this.multiply(scalar, false);
  }
  /** Convert point to 2d xy affine point. (X, Y, Z) ∋ (x=X/Z, y=Y/Z) */
  toAffine() {
    const { X, Y, Z } = this;
    if (this.equals(I))
      return { x: 0n, y: 1n };
    const iz = invert(Z, P);
    if (modP(Z * iz) !== 1n)
      throw new Error("invalid inverse");
    return { x: modP(X * iz), y: modP(Y * iz) };
  }
  toBytes() {
    const { x, y } = this.toAffine();
    const b = numTo32bLE(y);
    b[31] |= x & 1n ? 128 : 0;
    return b;
  }
  toHex() {
    return bytesToHex(this.toBytes());
  }
  clearCofactor() {
    return this.multiply(8n, false);
  }
  isSmallOrder() {
    return this.clearCofactor().is0();
  }
  isTorsionFree() {
    return this.multiply(N / 2n, false).double().add(this).is0();
  }
};
var G = new Point(Gx, Gy, 1n, mod(Gx * Gy));
var I = new Point(0n, 1n, 1n, 0n);
Point.BASE = G;
Point.ZERO = I;
var numTo32bLE = (num) => hexToBytes(padh(arange(num, 0n, B256), 64)).reverse();
var bytesToNumberLE = (b) => BigInt("0x" + bytesToHex(Uint8Array.from(abytes2(b)).reverse()));
var pow2 = (x, power) => {
  let r = x;
  while (power-- > 0) {
    r = modP(r * r);
  }
  return r;
};
var pow_2_252_3 = (x) => {
  const x2 = modP(x * x);
  const b2 = modP(x2 * x);
  const b4 = modP(pow2(b2, 2) * b2);
  const b5 = modP(pow2(b4, 1) * x);
  const b10 = modP(pow2(b5, 5) * b5);
  const b20 = modP(pow2(b10, 10) * b10);
  const b40 = modP(pow2(b20, 20) * b20);
  const b80 = modP(pow2(b40, 40) * b40);
  const b160 = modP(pow2(b80, 80) * b80);
  const b240 = modP(pow2(b160, 80) * b80);
  const b250 = modP(pow2(b240, 10) * b10);
  return modP(pow2(b250, 2) * x);
};
var RM1 = 0x2b8324804fc1df0b2b4d00993dfbd7a72f431806ad2fe478c4ee1b274a0ea0b0n;
var uvRatio = (u, v) => {
  const v3 = modP(v * modP(v * v));
  const v7 = modP(modP(v3 * v3) * v);
  const pow = pow_2_252_3(modP(u * v7));
  let x = modP(u * modP(v3 * pow));
  const vx2 = modP(v * modP(x * x));
  const root1 = x;
  const root2 = modP(x * RM1);
  const useRoot1 = vx2 === u;
  const useRoot2 = vx2 === mod(-u);
  const noRoot = vx2 === mod(-u * RM1);
  if (useRoot1)
    x = root1;
  if (useRoot2 || noRoot)
    x = root2;
  if ((mod(x) & 1n) === 1n)
    x = mod(-x);
  return { isValid: useRoot1 || useRoot2, value: x };
};
var modL_LE = (hash2) => modN(bytesToNumberLE(hash2));
var hashedToExtK = (hashed) => {
  const copy = snapshotBytes(hashed);
  const head = copy.slice(0, 32);
  head[0] &= 248;
  head[31] &= 127;
  head[31] |= 64;
  const prefix = copy.slice(32);
  const scalar = modL_LE(head);
  const point = G.multiply(scalar);
  const pointBytes = point.toBytes();
  return { head, prefix, scalar, point, pointBytes };
};
var getExtendedPublicKeyAsync = (secretKey) => callHashAsync(abytes2(secretKey, LEN, "secretKey")).then(hashedToExtK);
var getExtendedPublicKey = (secretKey) => hashedToExtK(callHash(abytes2(secretKey, LEN, "secretKey")));
var getPublicKey = (secretKey) => getExtendedPublicKey(secretKey).pointBytes;
var hashFinishSync = ({ input, finish }) => finish(callHash(input));
var _sign = (e, rBytes, msg) => {
  const { pointBytes: A, scalar: s } = e;
  const r = modL_LE(rBytes);
  const R = G.multiply(r).toBytes();
  const hashable = concatBytes(R, A, msg);
  const finish = (hashed) => {
    const S = modN(r + modL_LE(hashed) * s);
    return abytes2(concatBytes(R, numTo32bLE(S)), 64);
  };
  return { input: hashable, finish };
};
var sign = (message, secretKey) => {
  const m = snapshotBytes(message, "message");
  const e = getExtendedPublicKey(secretKey);
  return hashFinishSync(_sign(e, callHash(e.prefix, m), m));
};
var hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
var getOwnOption = (opts, key) => {
  if (hasOwn(opts, key))
    return opts[key];
  if (!(key in opts))
    return void 0;
  for (let p = Object.getPrototypeOf(opts); p !== null; p = Object.getPrototypeOf(p)) {
    if (!hasOwn(p, key))
      continue;
    if (p === Object.prototype)
      return void 0;
    throw new TypeError(`"${key}" option must be an own property`);
  }
  return void 0;
};
var getZip215 = (options) => {
  if (options === null || typeof options !== "object" || Array.isArray(options) || ArrayBuffer.isView(options) || Object.prototype.toString.call(options) !== "[object Object]")
    throw new TypeError("expected valid options object");
  const zip215 = getOwnOption(options, "zip215");
  return zip215 === void 0 ? true : abool2(zip215, "zip215");
};
var _verify = (sig, msg, publicKey, options) => {
  sig = snapshotBytes(sig, "signature", 64);
  msg = abytes2(msg, void 0, "message");
  publicKey = snapshotBytes(publicKey, "publicKey", LEN);
  const zip215 = getZip215(options);
  const r = sig.subarray(0, LEN);
  const s = bytesToNumberLE(sig.subarray(LEN, 64));
  let A, R, SB;
  try {
    A = Point.fromBytes(publicKey, zip215);
    R = Point.fromBytes(r, zip215);
    SB = G.multiply(s, false);
  } catch {
    return { input: Uint8Array.of(), finish: () => false };
  }
  const hashable = concatBytes(r, publicKey, msg);
  const finish = (hashed) => {
    if (!zip215 && A.isSmallOrder())
      return false;
    const k = modL_LE(hashed);
    const RkA = R.add(A.multiply(k, false));
    return RkA.subtract(SB).clearCofactor().is0();
  };
  return { input: hashable, finish };
};
var verify = (signature, message, publicKey, opts = {}) => hashFinishSync(_verify(signature, message, publicKey, opts));
var hashes = {
  sha512Async: async (message) => {
    const s = globalThis?.crypto?.subtle;
    if (!s)
      throw new Error("crypto.subtle must be defined, consider polyfill");
    return new Uint8Array(await s.digest("SHA-512", concatBytes(message)));
  },
  sha512: void 0
};
var randomSecretKey = (seed) => {
  return abytes2(seed === void 0 ? randomBytes() : seed, LEN, "seed");
};
var utils = /* @__PURE__ */ freeze({
  getExtendedPublicKeyAsync,
  getExtendedPublicKey,
  randomSecretKey
});
var precompute = () => {
  const points = [];
  let p = G;
  let b;
  for (let w = 0; w < 33; w++) {
    b = p;
    points.push(b);
    for (let i = 1; i < 128; i++) {
      b = b.add(p);
      points.push(b);
    }
    p = b.double();
  }
  return points;
};
var Gpows;
var ctneg = (cnd, p) => {
  const n = p.negate();
  return cnd ? n : p;
};
var wNAF = (n) => {
  const comp = Gpows ??= precompute();
  let p = I;
  let f = G;
  for (let w = 0; w < 33; w++) {
    let wbits = Number(n & 255n);
    n >>= 8n;
    if (wbits > 128) {
      wbits -= 256;
      n += 1n;
    }
    const off = w * 128;
    const offP = off + Math.abs(wbits) - 1;
    const isOddW = w % 2 !== 0;
    const isNeg = wbits < 0;
    if (wbits === 0) {
      f = f.add(ctneg(isOddW, comp[off]));
    } else {
      p = p.add(ctneg(isNeg, comp[offP]));
    }
  }
  if (n !== 0n)
    throw new Error("invalid wnaf");
  return { p, f };
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/signing.js
hashes.sha512 = sha512;
function generate(secretKey) {
  return getPublicKey(secretKey);
}
function sign2(data, rawSecret) {
  return sign(data, rawSecret);
}
function verify2(data, signature, rawPublicKey) {
  return verify(signature, data, rawPublicKey, {
    zip215: false
  });
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/util/util.js
var trimEnd = (input, char) => {
  const isNumber = typeof input === "number";
  let str = String(input);
  while (str.endsWith(char)) {
    str = str.slice(0, -1);
  }
  return isNumber ? Number(str) : str;
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/util/decode_encode_muxed_account.js
var MAX_UINT64 = BigInt("18446744073709551615");
function canonicalUint64Id(id) {
  return parseUint64Id(id).toString();
}
function parseUint64Id(id) {
  if (typeof id !== "string") {
    throw new Error("id should be a string representing a number (uint64)");
  }
  if (id.length > 22) {
    throw new Error("id must have at most 22 digits");
  }
  if (!/^\d+$/.test(id)) {
    throw new Error(`id is not a valid uint64 string: ${id}`);
  }
  const value = BigInt(id);
  if (value > MAX_UINT64) {
    throw new Error(
      `id value out of range for uint64 [0, ${MAX_UINT64}]: ${id}`
    );
  }
  return value;
}
function decodeAddressToMuxedAccount(address) {
  if (StrKey.isValidMed25519PublicKey(address)) {
    return _decodeAddressFullyToMuxedAccount(address);
  }
  return MuxedAccount.keyTypeEd25519(StrKey.decodeEd25519PublicKey(address));
}
function encodeMuxedAccountToAddress(muxedAccount) {
  if (muxedAccount.type === "keyTypeMuxedEd25519") {
    return _encodeMuxedAccountFullyToAddress(muxedAccount);
  }
  return StrKey.encodeEd25519PublicKey(muxedAccount.value.toBytes());
}
function encodeMuxedAccount(address, id) {
  if (!StrKey.isValidEd25519PublicKey(address)) {
    throw new Error("address should be a Stellar account ID (G...)");
  }
  return MuxedAccount.keyTypeMuxedEd25519(
    new MuxedAccountMed25519({
      id: Uint64.fromString(canonicalUint64Id(id)),
      ed25519: StrKey.decodeEd25519PublicKey(address)
    })
  );
}
function extractBaseAddress(address) {
  if (StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address)) {
    return address;
  }
  if (StrKey.isValidMuxedContract(address)) {
    return StrKey.encodeContract(
      StrKey.decodeMuxedContract(address).subarray(0, 32)
    );
  }
  if (!StrKey.isValidMed25519PublicKey(address)) {
    throw new TypeError(
      `expected an account or contract address (G..., M..., C... or W...), got ${address}`
    );
  }
  const muxedAccount = decodeAddressToMuxedAccount(address);
  if (muxedAccount.type !== "keyTypeMuxedEd25519") {
    throw new TypeError(`expected muxed account (M...), got ${address}`);
  }
  return StrKey.encodeEd25519PublicKey(muxedAccount.value.ed25519.toBytes());
}
function _decodeAddressFullyToMuxedAccount(address) {
  const rawBytes = StrKey.decodeMed25519PublicKey(address);
  return MuxedAccount.keyTypeMuxedEd25519(
    new MuxedAccountMed25519({
      id: Uint64.fromXdr(rawBytes.subarray(-8)),
      ed25519: rawBytes.subarray(0, -8)
    })
  );
}
function _encodeMuxedAccountFullyToAddress(muxedAccount) {
  if (muxedAccount.type === "keyTypeEd25519") {
    return encodeMuxedAccountToAddress(muxedAccount);
  }
  const muxed = muxedAccount.value;
  return StrKey.encodeMed25519PublicKey(
    concatUint8Arrays([
      muxed.ed25519.toBytes(),
      MuxedAccountMed25519.schema.encode(muxed.toXdrObject()).subarray(0, 8)
    ])
  );
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/keypair.js
hashes.sha512 = sha512;
var MESSAGE_PREFIX = stringToUint8Array("Stellar Signed Message:\n");
function isSignature(value) {
  if (value instanceof Signature) return true;
  if (typeof value !== "object" || value === null) return false;
  const ctor = value.constructor;
  if (ctor?.schema?.name !== Signature.schema.name) return false;
  return typeof value.toBytes === "function";
}
function toBytes(input) {
  return typeof input === "string" ? stringToUint8Array(input) : Uint8Array.from(input);
}
var Keypair = class {
  type;
  _publicKey;
  _secretSeed;
  _secretKey;
  /**
   * @param keys - at least one of keys must be provided.
   *   - `type`: public-key signature system name (currently only `ed25519` keys are supported)
   *   - `publicKey`: raw public key
   *   - `secretKey`: raw secret key (32-byte secret seed in ed25519)
   */
  constructor(keys) {
    if (keys.type !== "ed25519") {
      throw new Error("Invalid keys type");
    }
    this.type = keys.type;
    if ("secretKey" in keys) {
      const secretKey = toBytes(keys.secretKey);
      if (secretKey.length !== 32) {
        throw new Error("secretKey length is invalid");
      }
      this._secretSeed = secretKey;
      this._publicKey = generate(secretKey);
      this._secretKey = secretKey;
      if (keys.publicKey && !areUint8ArraysEqual(this._publicKey, toBytes(keys.publicKey))) {
        throw new Error("secretKey does not match publicKey");
      }
    } else if ("publicKey" in keys) {
      this._publicKey = toBytes(keys.publicKey);
      if (this._publicKey.length !== 32) {
        throw new Error("publicKey length is invalid");
      }
    } else {
      throw new Error(
        "At least one of publicKey or secretKey must be provided"
      );
    }
  }
  /**
   * Creates a new `Keypair` instance from secret. This can either be secret key or secret seed depending
   * on underlying public-key signature system. Currently `Keypair` only supports ed25519.
   * @param secret - secret key (ex. `SDAK....`)
   */
  static fromSecret(secret) {
    const rawSecret = StrKey.decodeEd25519SecretSeed(secret);
    return this.fromRawEd25519Seed(rawSecret);
  }
  /**
   * Creates a new `Keypair` object from ed25519 secret key seed raw bytes.
   *
   * @param rawSeed - raw 32-byte ed25519 secret key seed
   */
  static fromRawEd25519Seed(rawSeed) {
    return new this({ type: "ed25519", secretKey: rawSeed });
  }
  /**
   * Returns `Keypair` object representing network master key.
   * @param networkPassphrase - passphrase of the target stellar network (e.g. "Public Global Stellar Network ; September 2015")
   */
  static master(networkPassphrase) {
    if (!networkPassphrase) {
      throw new Error(
        "No network selected. Please pass a network argument, e.g. `Keypair.master(Networks.PUBLIC)`."
      );
    }
    return this.fromRawEd25519Seed(hash(networkPassphrase));
  }
  /**
   * Creates a new `Keypair` object from public key.
   * @param publicKey - public key (ex. `GB3KJPLFUYN5VL6R3GU3EGCGVCKFDSD7BEDX42HWG5BWFKB3KQGJJRMA`)
   */
  static fromPublicKey(publicKey) {
    const rawPublicKey = StrKey.decodeEd25519PublicKey(publicKey);
    if (rawPublicKey.length !== 32) {
      throw new Error("Invalid Stellar public key");
    }
    return new this({ type: "ed25519", publicKey: rawPublicKey });
  }
  /**
   * Create a random `Keypair` object.
   */
  static random() {
    const secretKey = utils.randomSecretKey();
    return this.fromRawEd25519Seed(secretKey);
  }
  /** Returns this public key as an xdr.AccountId. */
  xdrAccountId() {
    return PublicKey.publicKeyTypeEd25519(this._publicKey);
  }
  /** Returns this public key as an xdr.PublicKey. */
  xdrPublicKey() {
    return PublicKey.publicKeyTypeEd25519(this._publicKey);
  }
  /**
   * Creates a {@link xdr.MuxedAccount} object from the public key.
   *
   * You will get a different type of muxed account depending on whether or not
   * you pass an ID.
   *
   * @param id - the underlying muxed ID of the new account object, as a
   *     uint64 in decimal digits. Leading zeros are removed. At most 22 digits.
   */
  xdrMuxedAccount(id) {
    if (typeof id !== "undefined") {
      if (typeof id !== "string") {
        throw new TypeError(`expected string for ID, got ${typeof id}`);
      }
      return MuxedAccount.keyTypeMuxedEd25519(
        new MuxedAccountMed25519({
          id: Uint64.fromString(canonicalUint64Id(id)),
          ed25519: this._publicKey
        })
      );
    }
    return MuxedAccount.keyTypeEd25519(this._publicKey);
  }
  /**
   * Returns raw public key bytes
   */
  rawPublicKey() {
    return this._publicKey;
  }
  /**
   * Returns the signature hint for this keypair.
   * The hint is the last 4 bytes of the account ID XDR representation.
   */
  signatureHint() {
    const a = this.xdrAccountId().toXdr();
    return a.slice(a.length - 4);
  }
  /**
   * Returns public key associated with this `Keypair` object.
   */
  publicKey() {
    return StrKey.encodeEd25519PublicKey(this._publicKey);
  }
  /**
   * Returns secret key associated with this `Keypair` object.
   *
   * The secret key is encoded in Stellar format (e.g., `SDAK....`).
   *
   * @throws if no secret key is available
   */
  secret() {
    if (!this._secretSeed) {
      throw new Error("no secret key available");
    }
    if (this.type === "ed25519") {
      return StrKey.encodeEd25519SecretSeed(this._secretSeed);
    }
    throw new Error("Invalid Keypair type");
  }
  /**
   * Returns raw secret key bytes.
   *
   * @throws if no secret seed is available
   */
  rawSecretKey() {
    if (!this._secretSeed) {
      throw new Error("no secret seed available");
    }
    return this._secretSeed;
  }
  /**
   * Returns `true` if this `Keypair` object contains secret key and can sign.
   */
  canSign() {
    return !!this._secretKey;
  }
  /**
   * Signs data.
   *
   * @param data - data to sign
   * @throws if no secret key is available
   */
  sign(data) {
    if (!this._secretKey) {
      throw new Error("cannot sign: no secret key available");
    }
    return sign2(data, this._secretKey);
  }
  /**
   * Verifies if `signature` for `data` is valid.
   *
   * A well-formed signature that doesn't match returns `false`; an argument of
   * an unaccepted type throws, because reporting it as an invalid signature
   * would be indistinguishable from a forgery.
   *
   * @param data - signed data
   * @param signature - signature to verify, either raw bytes or the
   *    `xdr.Signature` wrapper that `DecoratedSignature.signature` holds
   * @throws a `TypeError` if `data` is not a `Uint8Array`, or if `signature` is
   *    neither a `Uint8Array` nor an `xdr.Signature` — a hex/base64 string, a
   *    plain array of byte values, or the `xdr.DecoratedSignature` that
   *    `tx.signatures[0]` holds is rejected rather than reported as an invalid
   *    signature.
   */
  verify(data, signature) {
    if (!isUint8Array(data)) {
      throw new TypeError(`expected Uint8Array for data, got ${typeof data}`);
    }
    const signatureBytes = isSignature(signature) ? signature.toBytes() : signature;
    if (!isUint8Array(signatureBytes)) {
      throw new TypeError(
        `expected Uint8Array or xdr.Signature for signature, got ${typeof signature}`
      );
    }
    try {
      return verify2(data, signatureBytes, this._publicKey);
    } catch {
      return false;
    }
  }
  /**
   * Signs an arbitrary message per SEP-53.
   *
   * The message is UTF-8 encoded (if a string), prefixed with the fixed
   * `"Stellar Signed Message:\n"` marker, hashed with SHA-256, and that hash is
   * signed with this keypair's ed25519 secret key.
   *
   * @param message - the message to sign (a UTF-8 string or raw bytes)
   * @returns the 64-byte ed25519 signature
   * @throws an `Error` if no secret key is available, or a `TypeError` if
   *    `message` is neither a string nor a `Uint8Array`
   * @see https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md
   */
  signMessage(message) {
    return this.sign(this._hashMessage(message));
  }
  /**
   * Verifies a SEP-53 signed message against this keypair's public key.
   *
   * @param message - the original message (a UTF-8 string or raw bytes)
   * @param signature - the 64-byte signature to verify, either raw bytes or an
   *    `xdr.Signature` wrapper
   * @returns `true` if `signature` is valid for `message` and this key
   * @throws a `TypeError` if `message` is neither a string nor a `Uint8Array`,
   *    or if `signature` is neither a `Uint8Array` nor an `xdr.Signature` (e.g.
   *    a hex/base64 signature string): an unaccepted type is rejected rather
   *    than reported as an invalid signature.
   * @see https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md
   */
  verifyMessage(message, signature) {
    return this.verify(this._hashMessage(message), signature);
  }
  /**
   * Computes the SEP-53 message hash:
   * `SHA-256("Stellar Signed Message:\n" + message)`.
   */
  _hashMessage(message) {
    if (typeof message !== "string" && !isUint8Array(message)) {
      throw new TypeError(
        `expected string or Uint8Array for message, got ${typeof message}`
      );
    }
    const messageBytes = typeof message === "string" ? stringToUint8Array(message) : message;
    return hash(concatUint8Arrays([MESSAGE_PREFIX, messageBytes]));
  }
  /**
   * Returns the decorated signature (hint+sig) for arbitrary data.
   *
   * The returned structure can be added directly to a transaction envelope.
   *
   * @param data - arbitrary data to sign
   *
   * @see TransactionBase.addDecoratedSignature
   */
  signDecorated(data) {
    const signature = this.sign(data);
    const hint = this.signatureHint();
    return new DecoratedSignature({ hint, signature });
  }
  /**
   * Returns the raw decorated signature (hint+sig) for a signed payload signer.
   *
   *  The hint is defined as the last 4 bytes of the signer key XORed with last
   *  4 bytes of the payload (zero-left-padded if necessary).
   *
   * @param data - data to both sign and treat as the payload
   *
   * @see https://github.com/stellar/stellar-protocol/blob/master/core/cap-0040.md#signature-hint
   * @see TransactionBase.addDecoratedSignature
   */
  signPayloadDecorated(data) {
    const signature = this.sign(data);
    const keyHint = this.signatureHint();
    const hint = new Uint8Array(4);
    hint.set(data.slice(-4), 0);
    for (let i = 0; i < hint.length; i++) {
      hint[i] = hint[i] ^ keyHint[i];
    }
    return new DecoratedSignature({
      hint,
      signature
    });
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/asset.js
var AssetType2 = {
  native: "native",
  credit4: "credit_alphanum4",
  credit12: "credit_alphanum12",
  liquidityPoolShares: "liquidity_pool_shares"
};
function asciiCompare(a, b) {
  return compareUint8Arrays(stringToUint8Array(a), stringToUint8Array(b));
}
var Asset = class _Asset {
  /** The asset code. */
  code;
  /** The account ID of the issuer. Undefined for the native asset. */
  issuer;
  /**
   * The XDR union arm this asset encodes to. A private field so the object's
   * JSON/spread shape keeps only the code and issuer.
   */
  #rawAssetType;
  /**
   * @param code - The asset code.
   * @param issuer - The account ID of the issuer.
   */
  constructor(code, issuer) {
    if (!/^[a-zA-Z0-9]{1,12}$/.test(code)) {
      throw new Error(
        "Asset code is invalid (maximum alphanumeric, 12 characters at max)"
      );
    }
    if (String(code).toLowerCase() !== "xlm" && !issuer) {
      throw new Error("Issuer cannot be null");
    }
    if (issuer && !StrKey.isValidEd25519PublicKey(issuer)) {
      throw new Error("Issuer is invalid");
    }
    if (!issuer && String(code).toLowerCase() === "xlm") {
      this.code = "XLM";
    } else {
      this.code = code;
    }
    this.issuer = issuer;
    this.#rawAssetType = _Asset.#deriveRawAssetType(this.code, issuer);
  }
  static #deriveRawAssetType(code, issuer) {
    if (!issuer) {
      return AssetType.assetTypeNative;
    }
    return code.length <= 4 ? AssetType.assetTypeCreditAlphanum4 : AssetType.assetTypeCreditAlphanum12;
  }
  /**
   * Returns an asset object for the native asset.
   */
  static native() {
    return new _Asset("XLM");
  }
  /**
   * Returns an asset object from its XDR object representation.
   * @param assetXdr - The asset xdr object.
   */
  static fromOperation(assetXdr) {
    let anum;
    let code;
    let issuer;
    switch (assetXdr.type) {
      case "assetTypeNative":
        return this.native();
      case "assetTypeCreditAlphanum4":
        anum = assetXdr.alphaNum4;
        issuer = StrKey.encodeEd25519PublicKey(anum.issuer.ed25519.toBytes());
        code = trimEnd(
          uint8ArrayToString(anum.assetCode.toBytes()),
          "\0"
        );
        return new this(code, issuer);
      case "assetTypeCreditAlphanum12": {
        anum = assetXdr.alphaNum12;
        issuer = StrKey.encodeEd25519PublicKey(anum.issuer.ed25519.toBytes());
        code = trimEnd(
          uint8ArrayToString(anum.assetCode.toBytes()),
          "\0"
        );
        const asset = new this(code, issuer);
        asset.#rawAssetType = AssetType.assetTypeCreditAlphanum12;
        return asset;
      }
      default:
        throw new Error("Invalid asset type received: " + assetXdr.type);
    }
  }
  /**
   * Returns the xdr.Asset object for this asset.
   */
  toXdrObject() {
    return this._toXdrObject(Asset$1);
  }
  /**
   * Returns the xdr.ChangeTrustAsset object for this asset.
   */
  toChangeTrustXdrObject() {
    return this._toXdrObject(ChangeTrustAsset);
  }
  /**
   * Returns the xdr.TrustLineAsset object for this asset.
   */
  toTrustLineXdrObject() {
    return this._toXdrObject(TrustLineAsset);
  }
  /**
   * @deprecated Use {@link toXdrObject} instead.
   * Deprecated in version v17.0.0
   */
  toXDRObject() {
    return this.toXdrObject();
  }
  /**
   * @deprecated Use {@link toChangeTrustXdrObject} instead.
   * Deprecated in version v17.0.0
   */
  toChangeTrustXDRObject() {
    return this.toChangeTrustXdrObject();
  }
  /**
   * @deprecated Use {@link toTrustLineXdrObject} instead.
   * Deprecated in version v17.0.0
   */
  toTrustLineXDRObject() {
    return this.toTrustLineXdrObject();
  }
  /**
   * Returns the would-be contract ID (`C...` format) for this asset on a given
   * network.
   *
   * @param networkPassphrase - indicates which network the contract
   *    ID should refer to, since every network will have a unique ID for the
   *    same contract (see {@link Networks} for options)
   *
   * @remarks
   * **Warning:** This makes no guarantee that this contract actually *exists*.
   */
  contractId(networkPassphrase) {
    const networkId = hash(stringToUint8Array(networkPassphrase));
    const preimage = HashIdPreimage.envelopeTypeContractId(
      new HashIdPreimageContractId({
        networkId,
        contractIdPreimage: ContractIdPreimage.contractIdPreimageFromAsset(
          this.toXdrObject()
        )
      })
    );
    return StrKey.encodeContract(hash(preimage.toXdr()));
  }
  /**
   * Returns the xdr object for this asset.
   * @param xdrAsset - The xdr asset constructor.
   */
  _toXdrObject(xdrAsset) {
    if (this.isNative()) {
      return xdrAsset.assetTypeNative();
    }
    if (!this.issuer) {
      throw new Error("Issuer cannot be null for non-native asset");
    }
    if (this.getRawAssetType().value === AssetType.assetTypeCreditAlphanum4.value) {
      const assetType2 = new AlphaNum4({
        assetCode: stringToUint8Array(this.code.padEnd(4, "\0")),
        issuer: Keypair.fromPublicKey(this.issuer).xdrAccountId()
      });
      return xdrAsset.assetTypeCreditAlphanum4(assetType2);
    }
    const assetType = new AlphaNum12({
      assetCode: stringToUint8Array(this.code.padEnd(12, "\0")),
      issuer: Keypair.fromPublicKey(this.issuer).xdrAccountId()
    });
    return xdrAsset.assetTypeCreditAlphanum12(assetType);
  }
  /**
   * Returns the asset code
   */
  getCode() {
    return String(this.code);
  }
  /**
   * Returns the asset issuer
   */
  getIssuer() {
    if (this.issuer === void 0) {
      return void 0;
    }
    return String(this.issuer);
  }
  /**
   * @see [Assets concept](https://developers.stellar.org/docs/glossary/assets/)
   * Returns the asset type. Can be one of following types:
   *
   *  - `native`,
   *  - `credit_alphanum4`,
   *  - `credit_alphanum12`
   * @throws if asset type is unsupported.
   */
  getAssetType() {
    switch (this.getRawAssetType().value) {
      case AssetType.assetTypeNative.value:
        return AssetType2.native;
      case AssetType.assetTypeCreditAlphanum4.value:
        return AssetType2.credit4;
      case AssetType.assetTypeCreditAlphanum12.value:
        return AssetType2.credit12;
      default:
        throw new Error(
          "Supported asset types are: native, credit_alphanum4, credit_alphanum12. received: " + this.getRawAssetType().name
        );
    }
  }
  /**
   * Returns the raw XDR representation of the asset type
   */
  getRawAssetType() {
    const { code, issuer } = this;
    if (#rawAssetType in this) {
      return this.#rawAssetType;
    }
    return _Asset.#deriveRawAssetType(code, issuer);
  }
  /**
   * Returns true if this asset object is the native asset.
   */
  isNative() {
    return !this.issuer;
  }
  /**
   * Returns true if this asset equals the given asset.
   *
   * @param asset - Asset to compare
   */
  equals(asset) {
    return this.code === asset.getCode() && this.issuer === asset.getIssuer() && this.getRawAssetType().value === asset.getRawAssetType().value;
  }
  /**
   * Returns a string representation of this asset.
   *
   * Native assets return `"native"`. Non-native assets return `"code:issuer"`.
   */
  toString() {
    if (this.isNative()) {
      return "native";
    }
    return `${this.getCode()}:${this.getIssuer()}`;
  }
  /**
   * Compares two assets according to the criteria:
   *
   *  1. First compare the type (`native < alphanum4 < alphanum12`).
   *  2. If the types are equal, compare the assets codes.
   *  3. If the asset codes are equal, compare the issuers.
   *
   * @param assetA - the first asset
   * @param assetB - the second asset
   */
  static compare(assetA, assetB) {
    if (!assetA || !(assetA instanceof _Asset)) {
      throw new Error("assetA is invalid");
    }
    if (!assetB || !(assetB instanceof _Asset)) {
      throw new Error("assetB is invalid");
    }
    if (assetA.equals(assetB)) {
      return 0;
    }
    const xdrAtype = assetA.getRawAssetType().value;
    const xdrBtype = assetB.getRawAssetType().value;
    if (xdrAtype !== xdrBtype) {
      return xdrAtype < xdrBtype ? -1 : 1;
    }
    const result = asciiCompare(assetA.getCode(), assetB.getCode());
    if (result !== 0) {
      return result;
    }
    const issuerA = assetA.getIssuer();
    const issuerB = assetB.getIssuer();
    if (issuerA === void 0 || issuerB === void 0) {
      throw new Error("Issuer is undefined for non-native asset");
    }
    return compareUint8Arrays(
      StrKey.decodeEd25519PublicKey(issuerA),
      StrKey.decodeEd25519PublicKey(issuerB)
    );
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/get_liquidity_pool_id.js
var LiquidityPoolFeeV18 = 30;
function getLiquidityPoolId(liquidityPoolType, liquidityPoolParameters) {
  if (liquidityPoolType !== "constant_product") {
    throw new Error("liquidityPoolType is invalid");
  }
  const { assetA, assetB, fee } = liquidityPoolParameters ?? {};
  if (!assetA || !(assetA instanceof Asset)) {
    throw new Error("assetA is invalid");
  }
  if (!assetB || !(assetB instanceof Asset)) {
    throw new Error("assetB is invalid");
  }
  if (!fee || fee !== LiquidityPoolFeeV18) {
    throw new Error("fee is invalid");
  }
  if (Asset.compare(assetA, assetB) !== -1) {
    throw new Error("Assets are not in lexicographic order");
  }
  const payload = LiquidityPoolParameters.liquidityPoolConstantProduct(
    new LiquidityPoolConstantProductParameters({
      assetA: assetA.toXdrObject(),
      assetB: assetB.toXdrObject(),
      fee
    })
  ).toXdr();
  return hash(payload);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/transaction_base.js
var sdkOwned = /* @__PURE__ */ new WeakSet();
function markSdkOwned(envelope) {
  sdkOwned.add(envelope);
  return envelope;
}
function ownEnvelope(envelope, isExpected, expected) {
  const isString = typeof envelope === "string";
  const input = isString ? TransactionEnvelope.fromXdr(base64ToUint8Array(envelope)) : envelope;
  if (!isExpected(input)) {
    throw new Error(
      `Invalid TransactionEnvelope: expected an ${expected} but received an ${input.type}.`
    );
  }
  if (isString || sdkOwned.has(input)) {
    return input;
  }
  let own;
  try {
    own = TransactionEnvelope.fromXdr(input.toXdr());
  } catch (error) {
    throw new Error(
      `Invalid TransactionEnvelope: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  if (!isExpected(own)) {
    throw new Error(
      `TransactionEnvelope changed type in the copy: ${input.type} became ${own.type}.`
    );
  }
  return own;
}
var TransactionBase = class {
  _tx;
  _signatures;
  _fee;
  _networkPassphrase;
  constructor(tx, signatures, fee, networkPassphrase) {
    if (typeof networkPassphrase !== "string") {
      throw new Error(
        `Invalid passphrase provided to Transaction: expected a string but got a ${typeof networkPassphrase}`
      );
    }
    this._networkPassphrase = networkPassphrase;
    this._tx = tx;
    this._signatures = signatures;
    this._fee = fee;
  }
  /** The list of signatures for this transaction. */
  get signatures() {
    return this._signatures;
  }
  set signatures(_value) {
    throw new Error("Transaction is immutable");
  }
  /**
   * The underlying XDR transaction object.
   *
   * Returns a defensive copy so that external mutations cannot alter the
   * transaction that will be signed or serialized.
   *
   * @throws if the internal transaction is not a recognized XDR type
   */
  get tx() {
    const buf = this._tx.toXdr();
    if (this._tx instanceof Transaction$1) {
      return Transaction$1.fromXdr(buf);
    }
    if (this._tx instanceof TransactionV0) {
      return TransactionV0.fromXdr(buf);
    }
    if (this._tx instanceof FeeBumpTransaction$1) {
      return FeeBumpTransaction$1.fromXdr(buf);
    }
    throw new Error("Unknown transaction type");
  }
  set tx(_value) {
    throw new Error("Transaction is immutable");
  }
  /** The total fee for this transaction, in stroops. */
  get fee() {
    return this._fee;
  }
  set fee(_value) {
    throw new Error("Transaction is immutable");
  }
  /** The network passphrase for this transaction. */
  get networkPassphrase() {
    return this._networkPassphrase;
  }
  set networkPassphrase(_networkPassphrase) {
    throw new Error("Transaction is immutable");
  }
  /**
   * Signs the transaction with the given {@link Keypair}.
   * @param keypairs - Keypairs of signers
   */
  sign(...keypairs) {
    const txHash = this.hash();
    keypairs.forEach((kp) => {
      const sig = kp.signDecorated(txHash);
      this.signatures.push(sig);
    });
  }
  /**
   * Signs a transaction with the given {@link Keypair}. Useful if someone sends
   * you a transaction XDR for you to sign and return (see
   * {@link addSignature} for more information).
   *
   * When you get a transaction XDR to sign....
   * - Instantiate a `Transaction` object with the XDR
   * - Use {@link Keypair} to generate a keypair object for your Stellar seed.
   * - Run `getKeypairSignature` with that keypair
   * - Send back the signature along with your publicKey (not your secret seed!)
   *
   * Example:
   * ```javascript
   * // `transactionXDR` is a string from the person generating the transaction
   * const transaction = new Transaction(transactionXDR, networkPassphrase);
   * const keypair = Keypair.fromSecret(myStellarSeed);
   * return transaction.getKeypairSignature(keypair);
   * ```
   *
   * Returns the base64-encoded signature string for the given keypair.
   *
   * @param keypair - Keypair of signer
   */
  getKeypairSignature(keypair) {
    return uint8ArrayToBase64(keypair.sign(this.hash()));
  }
  /**
   * Add a signature to the transaction. Useful when a party wants to pre-sign
   * a transaction but doesn't want to give access to their secret keys.
   * This will also verify whether the signature is valid.
   *
   * Here's how you would use this feature to solicit multiple signatures.
   * - Use `TransactionBuilder` to build a new transaction.
   * - Make sure to set a long enough timeout on that transaction to give your
   * signers enough time to sign!
   * - Once you build the transaction, use `transaction.toXdr()` to get the
   * base64-encoded XDR string.
   * - _Warning!_ Once you've built this transaction, don't submit any other
   * transactions onto your account! Doing so will invalidate this pre-compiled
   * transaction!
   * - Send this XDR string to your other parties. They can use the instructions
   * for {@link getKeypairSignature} to sign the transaction.
   * - They should send you back their `publicKey` and the `signature` string
   * from {@link getKeypairSignature}, both of which you pass to
   * this function.
   *
   * @param publicKey - the public key of the signer
   * @param signature - the base64 value of the signature XDR
   */
  addSignature(publicKey = "", signature = "") {
    if (!signature || typeof signature !== "string") {
      throw new Error("Invalid signature");
    }
    if (!publicKey || typeof publicKey !== "string") {
      throw new Error("Invalid publicKey");
    }
    let keypair;
    let hint;
    const signatureBytes = base64ToUint8Array(signature);
    try {
      keypair = Keypair.fromPublicKey(publicKey);
      hint = keypair.signatureHint();
    } catch {
      throw new Error("Invalid publicKey");
    }
    if (!keypair.verify(this.hash(), signatureBytes)) {
      throw new Error("Invalid signature");
    }
    this.signatures.push(
      new DecoratedSignature({
        hint,
        signature: signatureBytes
      })
    );
  }
  /**
   * Add a decorated signature directly to the transaction envelope.
   *
   * @param signature - raw signature to add
   *
   * @see Keypair.signDecorated
   * @see Keypair.signPayloadDecorated
   */
  addDecoratedSignature(signature) {
    this.signatures.push(signature);
  }
  /**
   * Add `hashX` signer preimage as signature.
   * @param preimage - preimage of hash used as signer
   */
  signHashX(preimage) {
    if (typeof preimage === "string") {
      preimage = hexToUint8Array(preimage);
    }
    if (preimage.length > 64) {
      throw new Error("preimage cannot be longer than 64 bytes");
    }
    const signature = preimage;
    const hashX = hash(preimage);
    const hint = hashX.subarray(hashX.length - 4);
    this.signatures.push(new DecoratedSignature({ hint, signature }));
  }
  /**
   * Returns a hash for this transaction, suitable for signing.
   */
  hash() {
    return hash(this.signatureBase());
  }
  /** Returns the signature base for this transaction, to be overridden by subclasses. */
  signatureBase() {
    throw new Error("Implement in subclass");
  }
  /** Returns the XDR transaction envelope, to be overridden by subclasses. */
  toEnvelope() {
    throw new Error("Implement in subclass");
  }
  /**
   * Returns the transaction envelope as a base64-encoded XDR string.
   */
  toXdr() {
    return this.toEnvelope().toXdr("base64");
  }
  /**
   * @deprecated Use {@link toXdr} instead.
   * Deprecated in version v17.0.0
   */
  toXDR() {
    return this.toXdr();
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/liquidity_pool_asset.js
var LiquidityPoolAsset = class {
  assetA;
  assetB;
  fee;
  /**
   * @param assetA - The first asset in the Pool, it must respect the rule `assetA < assetB`. See {@link Asset.compare} for more details on how assets are sorted.
   * @param assetB - The second asset in the Pool, it must respect the rule `assetA < assetB`. See {@link Asset.compare} for more details on how assets are sorted.
   * @param fee - The liquidity pool fee. For now the only fee supported is `30`.
   */
  constructor(assetA, assetB, fee) {
    if (!assetA || !(assetA instanceof Asset)) {
      throw new Error("assetA is invalid");
    }
    if (!assetB || !(assetB instanceof Asset)) {
      throw new Error("assetB is invalid");
    }
    if (Asset.compare(assetA, assetB) !== -1) {
      throw new Error("Assets are not in lexicographic order");
    }
    if (!fee || fee !== LiquidityPoolFeeV18) {
      throw new Error("fee is invalid");
    }
    this.assetA = assetA;
    this.assetB = assetB;
    this.fee = fee;
  }
  /**
   * Returns a liquidity pool asset object from its XDR ChangeTrustAsset object
   * representation.
   *
   * @param ctAssetXdr - The asset XDR object.
   */
  static fromOperation(ctAssetXdr) {
    const assetType = ctAssetXdr.type;
    if (assetType === "assetTypePoolShare") {
      const liquidityPoolParameters = ctAssetXdr.value.value;
      return new this(
        Asset.fromOperation(liquidityPoolParameters.assetA),
        Asset.fromOperation(liquidityPoolParameters.assetB),
        liquidityPoolParameters.fee
      );
    }
    throw new Error(`Invalid asset type: ${assetType}`);
  }
  /**
   * Returns the `xdr.ChangeTrustAsset` object for this liquidity pool asset.
   *
   * Note: To convert from an {@link Asset | `Asset`} to `xdr.ChangeTrustAsset`
   * please refer to the
   * {@link Asset.toChangeTrustXdrObject | `Asset.toChangeTrustXdrObject`} method.
   */
  toXdrObject() {
    const lpConstantProductParamsXdr = new LiquidityPoolConstantProductParameters({
      assetA: this.assetA.toXdrObject(),
      assetB: this.assetB.toXdrObject(),
      fee: this.fee
    });
    const lpParamsXdr = LiquidityPoolParameters.liquidityPoolConstantProduct(
      lpConstantProductParamsXdr
    );
    return ChangeTrustAsset.assetTypePoolShare(lpParamsXdr);
  }
  /**
   * @deprecated Use {@link toXdrObject} instead.
   * Deprecated in version v17.0.0
   */
  toXDRObject() {
    return this.toXdrObject();
  }
  /**
   * Returns liquidity pool parameters.
   */
  getLiquidityPoolParameters() {
    return {
      ...this,
      assetA: this.assetA,
      assetB: this.assetB,
      fee: this.fee
    };
  }
  /**
   * Returns the asset type, always `"liquidity_pool_shares"`.
   *
   * @see [Assets concept](https://developers.stellar.org/docs/glossary/assets/)
   */
  getAssetType() {
    return "liquidity_pool_shares";
  }
  /**
   * Returns true if this liquidity pool asset equals the given one.
   *
   * @param other - the LiquidityPoolAsset to compare
   */
  equals(other) {
    return this.assetA.equals(other.assetA) && this.assetB.equals(other.assetB) && this.fee === other.fee;
  }
  /** Returns a string representation in `liquidity_pool:<hex pool id>` format. */
  toString() {
    const poolId = uint8ArrayToHex(
      getLiquidityPoolId("constant_product", this.getLiquidityPoolParameters())
    );
    return `liquidity_pool:${poolId}`;
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/claimant.js
var Claimant = class _Claimant {
  _destination;
  _predicate;
  /**
   * @param destination - The destination account ID.
   * @param predicate - The claim predicate.
   */
  constructor(destination, predicate) {
    if (!StrKey.isValidEd25519PublicKey(destination)) {
      throw new Error("Destination is invalid");
    }
    this._destination = destination;
    if (!predicate) {
      this._predicate = ClaimPredicate.claimPredicateUnconditional();
    } else if (predicate instanceof ClaimPredicate) {
      this._predicate = predicate;
    } else {
      throw new Error("Predicate should be an xdr.ClaimPredicate");
    }
  }
  /**
   * Returns an unconditional claim predicate
   */
  static predicateUnconditional() {
    return ClaimPredicate.claimPredicateUnconditional();
  }
  /**
   * Returns an `and` claim predicate
   * @param left - an xdr.ClaimPredicate
   * @param right - an xdr.ClaimPredicate
   */
  static predicateAnd(left, right) {
    if (!(left instanceof ClaimPredicate)) {
      throw new Error("left Predicate should be an xdr.ClaimPredicate");
    }
    if (!(right instanceof ClaimPredicate)) {
      throw new Error("right Predicate should be an xdr.ClaimPredicate");
    }
    return ClaimPredicate.claimPredicateAnd([left, right]);
  }
  /**
   * Returns an `or` claim predicate
   * @param left - an xdr.ClaimPredicate
   * @param right - an xdr.ClaimPredicate
   */
  static predicateOr(left, right) {
    if (!(left instanceof ClaimPredicate)) {
      throw new Error("left Predicate should be an xdr.ClaimPredicate");
    }
    if (!(right instanceof ClaimPredicate)) {
      throw new Error("right Predicate should be an xdr.ClaimPredicate");
    }
    return ClaimPredicate.claimPredicateOr([left, right]);
  }
  /**
   * Returns a `not` claim predicate
   * @param predicate - an xdr.ClaimPredicate
   */
  static predicateNot(predicate) {
    if (!(predicate instanceof ClaimPredicate)) {
      throw new Error("Predicate should be an xdr.ClaimPredicate");
    }
    return ClaimPredicate.claimPredicateNot(predicate);
  }
  /**
   * Returns a `BeforeAbsoluteTime` claim predicate
   *
   * This predicate will be fulfilled if the closing time of the ledger in
   * which the balance is claimed is less than this (absolute) Unix timestamp
   * (expressed in seconds).
   *
   * @param absBefore - Unix epoch (in seconds) as a string
   */
  static predicateBeforeAbsoluteTime(absBefore) {
    return ClaimPredicate.claimPredicateBeforeAbsoluteTime(
      Int64.fromString(absBefore)
    );
  }
  /**
   * Returns a `BeforeRelativeTime` claim predicate
   *
   * When the balance is created, this is converted to a `BeforeAbsoluteTime`
   * predicate by adding this relative time delta (in seconds) to the closing
   * time of the ledger that includes the CreateClaimableBalance operation. The
   * predicate is then fulfilled while the closing time of the ledger in which
   * the balance is claimed is less than that sum.
   *
   * @param seconds - seconds since closeTime of the ledger in which the ClaimableBalanceEntry was created (as string)
   */
  static predicateBeforeRelativeTime(seconds) {
    return ClaimPredicate.claimPredicateBeforeRelativeTime(
      Int64.fromString(seconds)
    );
  }
  /**
   * Returns a claimant object from its XDR object representation.
   * @param claimantXdr - The claimant xdr object.
   */
  static fromXdr(claimantXdr) {
    let value;
    switch (claimantXdr.type) {
      case "claimantTypeV0":
        value = claimantXdr.value;
        return new this(
          StrKey.encodeEd25519PublicKey(value.destination.value.toBytes()),
          value.predicate
        );
      default:
        throw new Error(`Invalid claimant type: ${claimantXdr.type}`);
    }
  }
  /**
   * @deprecated Use {@link Claimant.fromXdr} instead.
   * Deprecated in version v17.0.0
   */
  static fromXDR(claimantXdr) {
    return _Claimant.fromXdr(claimantXdr);
  }
  /**
   * Returns the xdr object for this claimant.
   */
  toXdrObject() {
    const claimant = new ClaimantV0({
      destination: Keypair.fromPublicKey(this._destination).xdrAccountId(),
      predicate: this._predicate
    });
    return Claimant$1.claimantTypeV0(claimant);
  }
  /**
   * @deprecated Use {@link toXdrObject} instead.
   * Deprecated in version v17.0.0
   */
  toXDRObject() {
    return this.toXdrObject();
  }
  /**
   * The destination account ID.
   */
  get destination() {
    return this._destination;
  }
  set destination(_value) {
    throw new Error("Claimant is immutable");
  }
  /**
   * The claim predicate.
   */
  get predicate() {
    return this._predicate;
  }
  set predicate(_value) {
    throw new Error("Claimant is immutable");
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/liquidity_pool_id.js
function isValidLiquidityPoolId(id) {
  return /^[a-f0-9]{64}$/.test(id);
}
var LiquidityPoolId = class _LiquidityPoolId {
  liquidityPoolId;
  /**
   * @param liquidityPoolId - The ID of the liquidity pool in string 'hex'.
   */
  constructor(liquidityPoolId) {
    if (!liquidityPoolId) {
      throw new Error("liquidityPoolId cannot be empty");
    }
    if (!isValidLiquidityPoolId(liquidityPoolId)) {
      throw new Error("Liquidity pool ID is not a valid hash");
    }
    this.liquidityPoolId = liquidityPoolId;
  }
  /**
   * Returns a liquidity pool ID object from its xdr.TrustLineAsset representation.
   * @param tlAssetXdr - The asset XDR object.
   */
  static fromOperation(tlAssetXdr) {
    const assetType = tlAssetXdr.type;
    if (assetType === "assetTypePoolShare") {
      const liquidityPoolId = uint8ArrayToHex(tlAssetXdr.value.value);
      return new _LiquidityPoolId(liquidityPoolId);
    }
    throw new Error(`Invalid asset type: ${assetType}`);
  }
  /**
   * Returns the `xdr.TrustLineAsset` object for this liquidity pool ID.
   *
   * Note: To convert from {@link Asset | `Asset`} to `xdr.TrustLineAsset` please
   * refer to the
   * {@link Asset.toTrustLineXdrObject | `Asset.toTrustLineXdrObject`} method.
   */
  toXdrObject() {
    const xdrPoolId = new PoolId(this.liquidityPoolId);
    return TrustLineAsset.assetTypePoolShare(xdrPoolId);
  }
  /**
   * @deprecated Use {@link toXdrObject} instead.
   * Deprecated in version v17.0.0
   */
  toXDRObject() {
    return this.toXdrObject();
  }
  /**
   * Returns the liquidity pool ID as a hex string.
   */
  getLiquidityPoolId() {
    return String(this.liquidityPoolId);
  }
  /**
   * Returns the asset type, always `"liquidity_pool_shares"`.
   *
   * @see [Assets concept](https://developers.stellar.org/docs/glossary/assets/)
   */
  getAssetType() {
    return "liquidity_pool_shares";
  }
  /**
   * Returns true if this liquidity pool ID equals the given one.
   *
   * @param asset - LiquidityPoolId to compare.
   */
  equals(asset) {
    return this.liquidityPoolId === asset.getLiquidityPoolId();
  }
  /**
   * Returns a string representation of this liquidity pool ID.
   */
  toString() {
    return `liquidity_pool:${this.liquidityPoolId}`;
  }
};

// node_modules/bignumber.js/dist/bignumber.mjs
var BigNumber = clone();
var isNumeric = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
var mathceil = Math.ceil;
var mathfloor = Math.floor;
var bignumberError = "[BigNumber Error] ";
var BASE = 1e14;
var LOG_BASE = 14;
var MAX_SAFE_INTEGER = 9007199254740991;
var POWS_TEN = [1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13];
var SQRT_BASE = 1e7;
var MAX = 1e9;
function clone(configObject) {
  var div, convertBase, basePrefix = /^(-?)0([xbo])(?=[^.])/i, isInfinityOrNaN = /^-?(Infinity|NaN)$/, whitespaceOrPlus = /^\s*\+(?!-)|^\s+|\s+$/g, P2 = BigNumber3.prototype = { constructor: BigNumber3, toString: null, valueOf: null }, ONE2 = new BigNumber3(1), DECIMAL_PLACES = 20, ROUNDING_MODE = 4, TO_EXP_NEG = -7, TO_EXP_POS = 21, MIN_EXP = -1e7, MAX_EXP = 1e7, CRYPTO = false, STRICT = true, MODULO_MODE = 1, POW_PRECISION = 0, FORMAT = {
    prefix: "",
    negativeSign: "-",
    positiveSign: "",
    groupSeparator: ",",
    groupSize: 3,
    secondaryGroupSize: 0,
    decimalSeparator: ".",
    fractionGroupSeparator: "",
    fractionGroupSize: 0,
    suffix: ""
  }, ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";
  function BigNumber3(v, b) {
    var e, i, str, t, x = this;
    if (!(x instanceof BigNumber3)) return new BigNumber3(v, b);
    t = typeof v;
    if (b == null) {
      if (isBigNumber(v)) {
        x.s = v.s;
        if (!v.c || v.e > MAX_EXP) {
          x.c = x.e = null;
        } else if (v.e < MIN_EXP) {
          x.c = [x.e = 0];
        } else {
          x.e = v.e;
          x.c = v.c.slice();
        }
        return;
      }
      if (t == "number") {
        if (v * 0 != 0) {
          x.s = isNaN(v) ? null : v < 0 ? -1 : 1;
          x.c = x.e = null;
          return;
        }
        x.s = 1 / v < 0 ? (v = -v, -1) : 1;
        if (v === ~~v) {
          for (e = 0, i = v; i >= 10; i /= 10, e++) ;
          if (e > MAX_EXP) {
            x.c = x.e = null;
          } else {
            x.e = e;
            x.c = [v];
          }
          return;
        }
        return parseValidString(x, String(v));
      }
      if (t == "bigint") {
        x.s = v < 0 ? (v = -v, -1) : 1;
        return parseValidString(x, String(v));
      }
      if (t == "string") {
        str = v;
      } else {
        if (STRICT) {
          throw Error(bignumberError + "BigNumber, string, number, or BigInt expected: " + v);
        }
        str = String(v);
      }
      if (isNumeric.test(str)) {
        x.s = str.charCodeAt(0) == 45 ? (str = str.slice(1), -1) : 1;
        return parseValidString(x, str);
      }
      str = str.replace(whitespaceOrPlus, "");
      if (isInfinityOrNaN.test(str)) {
        x.s = isNaN(str) ? null : str < 0 ? -1 : 1;
        x.c = x.e = null;
        return;
      }
      str = str.replace(basePrefix, function(m, p1, p2) {
        b = (p2 = p2.toLowerCase()) == "x" ? 16 : p2 == "b" ? 2 : 8;
        return p1;
      });
      if (b) {
        return parseBaseString(x, str, b, v);
      }
      str = str.replace(/(\d)_(?=\d)/g, "$1");
      if (isNumeric.test(str)) {
        x.s = str.charCodeAt(0) == 45 ? (str = str.slice(1), -1) : 1;
        return parseValidString(x, str);
      }
      if (STRICT) {
        throw Error(bignumberError + "Not a number: " + v);
      }
      x.s = x.c = x.e = null;
    } else {
      if (t != "string") {
        if (STRICT) {
          throw Error(bignumberError + "String expected: " + v);
        }
        v = String(v);
      }
      intCheck(b, 2, ALPHABET.length, "Base");
      parseBaseString(x, v.replace(whitespaceOrPlus, ""), b, v);
    }
  }
  BigNumber3.clone = clone;
  BigNumber3.ROUND_UP = 0;
  BigNumber3.ROUND_DOWN = 1;
  BigNumber3.ROUND_CEIL = 2;
  BigNumber3.ROUND_FLOOR = 3;
  BigNumber3.ROUND_HALF_UP = 4;
  BigNumber3.ROUND_HALF_DOWN = 5;
  BigNumber3.ROUND_HALF_EVEN = 6;
  BigNumber3.ROUND_HALF_CEIL = 7;
  BigNumber3.ROUND_HALF_FLOOR = 8;
  BigNumber3.EUCLID = 9;
  BigNumber3.config = BigNumber3.set = function(obj) {
    var p, v;
    if (obj != null) {
      if (typeof obj == "object") {
        if (obj.hasOwnProperty(p = "DECIMAL_PLACES")) {
          DECIMAL_PLACES = intCheck(obj[p], 0, MAX, p);
        }
        if (obj.hasOwnProperty(p = "ROUNDING_MODE")) {
          ROUNDING_MODE = intCheck(obj[p], 0, 8, p);
        }
        if (obj.hasOwnProperty(p = "EXPONENTIAL_AT")) {
          v = obj[p];
          if (isArray(v)) {
            intCheck(v[0], -MAX, 0, p);
            intCheck(v[1], 0, MAX, p);
            TO_EXP_NEG = v[0];
            TO_EXP_POS = v[1];
          } else {
            TO_EXP_NEG = -(TO_EXP_POS = intCheck(v, -MAX, MAX, p) < 0 ? -v : v);
          }
        }
        if (obj.hasOwnProperty(p = "RANGE")) {
          v = obj[p];
          if (v) {
            if (isArray(v)) {
              intCheck(v[0], -MAX, -1, p);
              intCheck(v[1], 1, MAX, p);
              MIN_EXP = v[0];
              MAX_EXP = v[1];
            } else {
              MIN_EXP = -(MAX_EXP = intCheck(v, -MAX, MAX, p) < 0 ? -v : v);
            }
          } else {
            throw Error(bignumberError + p + " cannot be zero: " + v);
          }
        }
        if (obj.hasOwnProperty(p = "CRYPTO")) {
          v = obj[p];
          if (v === !!v) {
            if (v) {
              if (typeof crypto != "undefined" && crypto && (crypto.getRandomValues || crypto.randomBytes)) {
                CRYPTO = v;
              } else {
                CRYPTO = !v;
                throw Error(bignumberError + "crypto unavailable");
              }
            } else {
              CRYPTO = v;
            }
          } else {
            throw Error(bignumberError + p + " not true or false: " + v);
          }
        }
        if (obj.hasOwnProperty(p = "STRICT")) {
          v = obj[p];
          if (v === !!v) {
            STRICT = v;
          } else {
            throw Error(bignumberError + p + " not true or false: " + v);
          }
        }
        if (obj.hasOwnProperty(p = "MODULO_MODE")) {
          MODULO_MODE = intCheck(obj[p], 0, 9, p);
        }
        if (obj.hasOwnProperty(p = "POW_PRECISION")) {
          POW_PRECISION = intCheck(obj[p], 0, MAX, p);
        }
        if (obj.hasOwnProperty(p = "FORMAT")) {
          v = obj[p];
          if (typeof v == "object") {
            for (p in v) {
              if (v.hasOwnProperty(p) && FORMAT.hasOwnProperty(p)) {
                FORMAT[p] = v[p];
              }
            }
          } else {
            throw Error(bignumberError + p + " not an object: " + v);
          }
        }
        if (obj.hasOwnProperty(p = "ALPHABET")) {
          v = obj[p];
          if (typeof v == "string" && !/^.?$|[+\-.\s]|(.).*\1/.test(v)) {
            ALPHABET = v;
          } else {
            throw Error(bignumberError + p + " invalid: " + v);
          }
        }
      } else {
        throw Error(bignumberError + "Object expected: " + obj);
      }
    }
    return {
      DECIMAL_PLACES,
      ROUNDING_MODE,
      EXPONENTIAL_AT: [TO_EXP_NEG, TO_EXP_POS],
      RANGE: [MIN_EXP, MAX_EXP],
      CRYPTO,
      STRICT,
      MODULO_MODE,
      POW_PRECISION,
      FORMAT,
      ALPHABET
    };
  };
  BigNumber3.fromFormat = function(str, options) {
    if (typeof str !== "string") {
      throw Error(bignumberError + "Not a string: " + str);
    }
    if (options == null) {
      options = FORMAT;
    } else if (typeof options != "object") {
      throw Error(bignumberError + "Argument not an object: " + options);
    } else {
      options = resolveFormatOptions(options);
    }
    var i, isNeg, integerPart, fractionPart, negativeSign = options.negativeSign || "-", positiveSign = options.positiveSign || "", prefix = options.prefix || "", suffix = options.suffix || "", groupSeparator = options.groupSeparator || "", decimalSeparator = options.decimalSeparator || ".", fractionGroupSeparator = options.fractionGroupSeparator || "";
    if (prefix && str.indexOf(prefix) === 0) str = str.slice(prefix.length);
    if (suffix && str.lastIndexOf(suffix) === str.length - suffix.length) {
      str = str.slice(0, -suffix.length);
    }
    if (negativeSign && str.indexOf(negativeSign) === 0) {
      str = str.slice(negativeSign.length);
      isNeg = true;
    } else if (positiveSign && str.indexOf(positiveSign) === 0) {
      str = str.slice(positiveSign.length);
    }
    i = str.indexOf(decimalSeparator);
    if (i < 0) {
      if (groupSeparator) {
        while (str.indexOf(groupSeparator) > -1) {
          str = str.replace(groupSeparator, "");
        }
      }
    } else {
      integerPart = str.slice(0, i);
      fractionPart = str.slice(i + decimalSeparator.length);
      if (groupSeparator) {
        while (integerPart.indexOf(groupSeparator) > -1) {
          integerPart = integerPart.replace(groupSeparator, "");
        }
      }
      if (fractionGroupSeparator) {
        while (fractionPart.indexOf(fractionGroupSeparator) > -1) {
          fractionPart = fractionPart.replace(fractionGroupSeparator, "");
        }
      }
      str = integerPart + "." + fractionPart;
    }
    return new BigNumber3(isNeg ? "-" + str : str);
  };
  BigNumber3.isBigNumber = function(v) {
    if (!isBigNumber(v)) return false;
    var i, n, c = v.c, e = v.e, s = v.s;
    if (!isArray(c)) {
      return c === null && e === null && (s === null || s === 1 || s === -1);
    }
    if (s !== 1 && s !== -1 || e < -MAX || e > MAX || e !== mathfloor(e)) {
      return false;
    }
    if (c[0] === 0) {
      return e === 0 && c.length === 1;
    }
    i = (e + 1) % LOG_BASE;
    if (i < 1) i += LOG_BASE;
    if (String(c[0]).length !== i) {
      return false;
    }
    for (i = 0; i < c.length; i++) {
      n = c[i];
      if (n < 0 || n >= BASE || n !== mathfloor(n)) return false;
    }
    return n !== 0;
  };
  BigNumber3.maximum = BigNumber3.max = function() {
    return maxOrMin(arguments, -1);
  };
  BigNumber3.minimum = BigNumber3.min = function() {
    return maxOrMin(arguments, 1);
  };
  BigNumber3.random = (function() {
    var pow2_53 = 9007199254740992;
    var random53bitInt = Math.random() * pow2_53 & 2097151 ? function() {
      return mathfloor(Math.random() * pow2_53);
    } : function() {
      return (Math.random() * 1073741824 | 0) * 8388608 + (Math.random() * 8388608 | 0);
    };
    return function(dp) {
      var a, b, e, k, v, i = 0, c = [], rand = new BigNumber3(ONE2);
      dp = dp == null ? DECIMAL_PLACES : intCheck(dp, 0, MAX);
      k = mathceil(dp / LOG_BASE);
      if (CRYPTO) {
        if (crypto.getRandomValues) {
          a = crypto.getRandomValues(new Uint32Array(k *= 2));
          for (; i < k; ) {
            v = a[i] * 131072 + (a[i + 1] >>> 11);
            if (v >= 9e15) {
              b = crypto.getRandomValues(new Uint32Array(2));
              a[i] = b[0];
              a[i + 1] = b[1];
            } else {
              c.push(v % 1e14);
              i += 2;
            }
          }
          i = k / 2;
        } else if (crypto.randomBytes) {
          a = crypto.randomBytes(k *= 7);
          for (; i < k; ) {
            v = (a[i] & 31) * 281474976710656 + a[i + 1] * 1099511627776 + a[i + 2] * 4294967296 + a[i + 3] * 16777216 + (a[i + 4] << 16) + (a[i + 5] << 8) + a[i + 6];
            if (v >= 9e15) {
              crypto.randomBytes(7).copy(a, i);
            } else {
              c.push(v % 1e14);
              i += 7;
            }
          }
          i = k / 7;
        } else {
          CRYPTO = false;
          throw Error(bignumberError + "crypto unavailable");
        }
      }
      if (!CRYPTO) {
        for (; i < k; ) {
          v = random53bitInt();
          if (v < 9e15) c[i++] = v % 1e14;
        }
      }
      k = c[--i];
      dp %= LOG_BASE;
      if (k && dp) {
        v = POWS_TEN[LOG_BASE - dp];
        c[i] = mathfloor(k / v) * v;
      }
      for (; c[i] === 0; c.pop(), i--) ;
      if (i < 0) {
        c = [e = 0];
      } else {
        for (e = -1; c[0] === 0; c.splice(0, 1), e -= LOG_BASE) ;
        for (i = 1, v = c[0]; v >= 10; v /= 10, i++) ;
        if (i < LOG_BASE) e -= LOG_BASE - i;
      }
      rand.e = e;
      rand.c = c;
      return rand;
    };
  })();
  BigNumber3.sum = function() {
    var i = 0, sum = new BigNumber3(0);
    for (; i < arguments.length; ) sum = sum.plus(arguments[i++]);
    return sum;
  };
  function parseValidString(x, str) {
    var e, i, len;
    if ((e = str.indexOf(".")) > -1) str = str.replace(".", "");
    if ((i = str.search(/e/i)) > 0) {
      if (e < 0) e = i;
      e += +str.slice(i + 1);
      str = str.substring(0, i);
    } else if (e < 0) {
      e = str.length;
    }
    for (i = 0; str.charCodeAt(i) === 48; i++) ;
    for (len = str.length; str.charCodeAt(--len) === 48; ) ;
    if (str = str.slice(i, ++len)) {
      len -= i;
      e = e - i - 1;
      if (e > MAX_EXP) {
        x.c = x.e = null;
      } else if (e < MIN_EXP) {
        x.c = [x.e = 0];
      } else {
        x.e = e;
        x.c = [];
        i = (e + 1) % LOG_BASE;
        if (e < 0) i += LOG_BASE;
        if (i < len) {
          if (i) x.c.push(+str.slice(0, i));
          for (len -= LOG_BASE; i < len; ) {
            x.c.push(+str.slice(i, i += LOG_BASE));
          }
          i = LOG_BASE - (str = str.slice(i)).length;
        } else {
          i -= len;
        }
        for (; i--; str += "0") ;
        x.c.push(+str);
      }
    } else {
      x.c = [x.e = 0];
    }
  }
  function parseBaseString(x, str, b, v) {
    var c, len, alphabet = ALPHABET.slice(0, b), i = 0, clean2 = "", hasDot = false, prevIsNumeral = false, caseChanged = false;
    x.s = str.charCodeAt(0) === 45 ? (str = str.slice(1), -1) : 1;
    for (len = str.length; i < len; i++) {
      c = str.charAt(i);
      if (alphabet.indexOf(c) >= 0) {
        clean2 += c;
        prevIsNumeral = true;
        continue;
      }
      if (c == "_") {
        if (prevIsNumeral && i + 1 < len) {
          prevIsNumeral = false;
          continue;
        }
      } else if (c == ".") {
        if (i == 0 || !hasDot && prevIsNumeral) {
          if (i + 1 == len) break;
          if (i == 0) clean2 = "0";
          clean2 += c;
          hasDot = true;
          prevIsNumeral = false;
          continue;
        }
      } else if (!caseChanged) {
        if (str == str.toUpperCase() && alphabet == alphabet.toLowerCase() && (str = str.toLowerCase()) || str == str.toLowerCase() && alphabet == alphabet.toUpperCase() && (str = str.toUpperCase())) {
          i = -1;
          clean2 = "";
          caseChanged = true;
          hasDot = prevIsNumeral = false;
          continue;
        }
      }
      if (STRICT) {
        throw Error(bignumberError + "Not a base " + b + " number: " + v);
      }
      x.s = x.c = x.e = null;
      return;
    }
    parseValidString(x, convertBase(clean2, b, 10, x.s));
  }
  convertBase = /* @__PURE__ */ (function() {
    var decimal = "0123456789";
    function toBaseOut(str, baseIn, baseOut, alphabet) {
      var j, arr = [0], arrL, i = 0, len = str.length;
      for (; i < len; ) {
        for (arrL = arr.length; arrL--; arr[arrL] *= baseIn) ;
        arr[0] += alphabet.indexOf(str.charAt(i++));
        for (j = 0; j < arr.length; j++) {
          if (arr[j] > baseOut - 1) {
            if (arr[j + 1] == null) arr[j + 1] = 0;
            arr[j + 1] += arr[j] / baseOut | 0;
            arr[j] %= baseOut;
          }
        }
      }
      return arr.reverse();
    }
    return function(str, baseIn, baseOut, sign3, callerIsToString) {
      var alphabet, d, e, k, r, x, xc, y, i = str.indexOf("."), dp = DECIMAL_PLACES, rm = ROUNDING_MODE;
      if (i >= 0) {
        k = POW_PRECISION;
        POW_PRECISION = 0;
        str = str.replace(".", "");
        y = new BigNumber3(baseIn);
        x = y.pow(str.length - i);
        POW_PRECISION = k;
        y.c = toBaseOut(
          toFixedPoint(coeffToString(x.c), x.e, "0"),
          10,
          baseOut,
          decimal
        );
        y.e = y.c.length;
      }
      xc = toBaseOut(str, baseIn, baseOut, callerIsToString ? (alphabet = ALPHABET, decimal) : (alphabet = decimal, ALPHABET));
      e = k = xc.length;
      for (; xc[--k] == 0; xc.pop()) ;
      if (!xc[0]) return alphabet.charAt(0);
      if (i < 0) {
        --e;
      } else {
        x.c = xc;
        x.e = e;
        x.s = sign3;
        x = div(x, y, dp, rm, baseOut);
        xc = x.c;
        r = x.r;
        e = x.e;
      }
      d = e + dp + 1;
      i = xc[d];
      k = baseOut / 2;
      r = r || d < 0 || xc[d + 1] != null;
      r = rm < 4 ? (i != null || r) && (rm == 0 || rm == (x.s < 0 ? 3 : 2)) : i > k || i == k && (rm == 4 || r || rm == 6 && xc[d - 1] & 1 || rm == (x.s < 0 ? 8 : 7));
      if (d < 1 || !xc[0]) {
        str = r ? toFixedPoint(alphabet.charAt(1), -dp, alphabet.charAt(0)) : alphabet.charAt(0);
      } else {
        if (d < xc.length) xc.length = d;
        if (r) {
          for (--baseOut; ++xc[--d] > baseOut; ) {
            xc[d] = 0;
            if (!d) {
              ++e;
              xc = [1].concat(xc);
            }
          }
        }
        for (k = xc.length; !xc[--k]; ) ;
        for (i = 0, str = ""; i <= k; str += alphabet.charAt(xc[i++])) ;
        str = toFixedPoint(str, e, alphabet.charAt(0));
      }
      return str;
    };
  })();
  div = /* @__PURE__ */ (function() {
    function multiply(x, k, base) {
      var m, temp, xlo, xhi, carry = 0, i = x.length, klo = k % SQRT_BASE, khi = k / SQRT_BASE | 0;
      for (x = x.slice(); i--; ) {
        xlo = x[i] % SQRT_BASE;
        xhi = x[i] / SQRT_BASE | 0;
        m = khi * xlo + xhi * klo;
        temp = klo * xlo + m % SQRT_BASE * SQRT_BASE + carry;
        carry = (temp / base | 0) + (m / SQRT_BASE | 0) + khi * xhi;
        x[i] = temp % base;
      }
      if (carry) x = [carry].concat(x);
      return x;
    }
    function compare2(a, b, aL, bL) {
      var i, cmp;
      if (aL != bL) {
        cmp = aL > bL ? 1 : -1;
      } else {
        for (i = cmp = 0; i < aL; i++) {
          if (a[i] != b[i]) {
            cmp = a[i] > b[i] ? 1 : -1;
            break;
          }
        }
      }
      return cmp;
    }
    function subtract(a, b, aL, base) {
      var i = 0;
      for (; aL--; ) {
        a[aL] -= i;
        i = a[aL] < b[aL] ? 1 : 0;
        a[aL] = i * base + a[aL] - b[aL];
      }
      for (; !a[0] && a.length > 1; a.splice(0, 1)) ;
    }
    return function(x, y, dp, rm, base) {
      var cmp, e, i, more, n, prod, prodL, q, qc, rem, remL, rem0, xi, xL, yc0, yL, yz, s = x.s == y.s ? 1 : -1, xc = x.c, yc = y.c;
      if (!xc || !xc[0] || !yc || !yc[0]) {
        return new BigNumber3(
          // Return NaN if either NaN, or both Infinity or 0.
          !x.s || !y.s || (xc ? yc && xc[0] == yc[0] : !yc) ? NaN : (
            // Return ±0 if x is ±0 or y is ±Infinity, or return ±Infinity as y is ±0.
            xc && xc[0] == 0 || !yc ? s * 0 : s / 0
          )
        );
      }
      q = new BigNumber3(s);
      qc = q.c = [];
      e = x.e - y.e;
      s = dp + e + 1;
      if (!base) {
        base = BASE;
        e = bitFloor(x.e / LOG_BASE) - bitFloor(y.e / LOG_BASE);
        s = s / LOG_BASE | 0;
      }
      for (i = 0; yc[i] == (xc[i] || 0); i++) ;
      if (yc[i] > (xc[i] || 0)) e--;
      if (s < 0) {
        qc.push(1);
        more = true;
      } else {
        xL = xc.length;
        yL = yc.length;
        i = 0;
        s += 2;
        n = mathfloor(base / (yc[0] + 1));
        if (n > 1) {
          yc = multiply(yc, n, base);
          xc = multiply(xc, n, base);
          yL = yc.length;
          xL = xc.length;
        }
        xi = yL;
        rem = xc.slice(0, yL);
        remL = rem.length;
        for (; remL < yL; rem[remL++] = 0) ;
        yz = yc.slice();
        yz = [0].concat(yz);
        yc0 = yc[0];
        if (yc[1] >= base / 2) yc0++;
        do {
          n = 0;
          cmp = compare2(yc, rem, yL, remL);
          if (cmp < 0) {
            rem0 = rem[0];
            if (yL != remL) rem0 = rem0 * base + (rem[1] || 0);
            n = mathfloor(rem0 / yc0);
            if (n > 1) {
              if (n >= base) n = base - 1;
              prod = multiply(yc, n, base);
              prodL = prod.length;
              remL = rem.length;
              while (compare2(prod, rem, prodL, remL) == 1) {
                n--;
                subtract(prod, yL < prodL ? yz : yc, prodL, base);
                prodL = prod.length;
                cmp = 1;
              }
            } else {
              if (n == 0) {
                cmp = n = 1;
              }
              prod = yc.slice();
              prodL = prod.length;
            }
            if (prodL < remL) prod = [0].concat(prod);
            subtract(rem, prod, remL, base);
            remL = rem.length;
            if (cmp == -1) {
              while (compare2(yc, rem, yL, remL) < 1) {
                n++;
                subtract(rem, yL < remL ? yz : yc, remL, base);
                remL = rem.length;
              }
            }
          } else if (cmp === 0) {
            n++;
            rem = [0];
          }
          qc[i++] = n;
          if (rem[0]) {
            rem[remL++] = xc[xi] || 0;
          } else {
            rem = [xc[xi]];
            remL = 1;
          }
        } while ((xi++ < xL || rem[0] != null) && s--);
        more = rem[0] != null;
        if (!qc[0]) qc.splice(0, 1);
      }
      if (base == BASE) {
        for (i = 1, s = qc[0]; s >= 10; s /= 10, i++) ;
        round(q, dp + (q.e = i + e * LOG_BASE - 1) + 1, rm, more);
      } else {
        q.e = e;
        q.r = +more;
      }
      return q;
    };
  })();
  function format(n, i, rm, id) {
    var c0, e, ne, len, str;
    rm = rm == null ? ROUNDING_MODE : intCheck(rm, 0, 8);
    if (!n.c) return n.toString();
    c0 = n.c[0];
    ne = n.e;
    if (i == null) {
      str = coeffToString(n.c);
      str = id == 1 || id == 2 && (ne <= TO_EXP_NEG || ne >= TO_EXP_POS) ? toExponential(str, ne) : toFixedPoint(str, ne, "0");
    } else {
      n = round(new BigNumber3(n), i, rm);
      e = n.e;
      str = coeffToString(n.c);
      len = str.length;
      if (id == 1 || id == 2 && (i <= e || e <= TO_EXP_NEG)) {
        for (; len < i; str += "0", len++) ;
        str = toExponential(str, e);
      } else {
        i -= ne + (id === 2 && e > ne);
        str = toFixedPoint(str, e, "0");
        if (e + 1 > len) {
          if (--i > 0) for (str += "."; i--; str += "0") ;
        } else {
          i += e - len;
          if (i > 0) {
            if (e + 1 == len) str += ".";
            for (; i--; str += "0") ;
          }
        }
      }
    }
    return n.s < 0 && c0 ? "-" + str : str;
  }
  function isBigNumber(v) {
    return v instanceof BigNumber3 || !!v && v._isBigNumber === true;
  }
  function maxOrMin(args, n) {
    var k, y, i = 1, x = new BigNumber3(args[0]);
    for (; i < args.length; i++) {
      y = new BigNumber3(args[i]);
      if (!y.s || (k = compare(x, y)) === n || k === 0 && x.s === n) {
        x = y;
      }
    }
    return x;
  }
  function normalise(n, c, e) {
    var i = 1, j = c.length;
    for (; !c[--j]; c.pop()) ;
    for (j = c[0]; j >= 10; j /= 10, i++) ;
    if ((e = i + e * LOG_BASE - 1) > MAX_EXP) {
      n.c = n.e = null;
    } else if (e < MIN_EXP) {
      n.c = [n.e = 0];
    } else {
      n.e = e;
      n.c = c;
    }
    return n;
  }
  function resolveFormatOptions(options) {
    var key, resolved = {};
    for (key in FORMAT) {
      if (FORMAT.hasOwnProperty(key)) {
        resolved[key] = options.hasOwnProperty(key) ? options[key] : FORMAT[key];
      }
    }
    return resolved;
  }
  function round(x, sd, rm, r) {
    var d, i, j, k, n, ni, rd, xc = x.c, pows10 = POWS_TEN;
    if (xc) {
      out: {
        for (d = 1, k = xc[0]; k >= 10; k /= 10, d++) ;
        i = sd - d;
        if (i < 0) {
          i += LOG_BASE;
          j = sd;
          n = xc[ni = 0];
          rd = mathfloor(n / pows10[d - j - 1] % 10);
        } else {
          ni = mathceil((i + 1) / LOG_BASE);
          if (ni >= xc.length) {
            if (r) {
              for (; xc.length <= ni; xc.push(0)) ;
              n = rd = 0;
              d = 1;
              i %= LOG_BASE;
              j = i - LOG_BASE + 1;
            } else {
              break out;
            }
          } else {
            n = k = xc[ni];
            for (d = 1; k >= 10; k /= 10, d++) ;
            i %= LOG_BASE;
            j = i - LOG_BASE + d;
            rd = j < 0 ? 0 : mathfloor(n / pows10[d - j - 1] % 10);
          }
        }
        r = r || sd < 0 || // Are there any non-zero digits after the rounding digit?
        // The expression  n % pows10[d - j - 1]  returns all digits of n to the right
        // of the digit at j, e.g. if n is 908714 and j is 2, the expression gives 714.
        xc[ni + 1] != null || (j < 0 ? n : n % pows10[d - j - 1]);
        r = rm < 4 ? (rd || r) && (rm == 0 || rm == (x.s < 0 ? 3 : 2)) : rd > 5 || rd == 5 && (rm == 4 || r || rm == 6 && // Check whether the digit to the left of the rounding digit is odd.
        (i > 0 ? j > 0 ? n / pows10[d - j] : 0 : xc[ni - 1]) % 10 & 1 || rm == (x.s < 0 ? 8 : 7));
        if (sd < 1 || !xc[0]) {
          xc.length = 0;
          if (r) {
            sd -= x.e + 1;
            xc[0] = pows10[(LOG_BASE - sd % LOG_BASE) % LOG_BASE];
            x.e = -sd || 0;
          } else {
            xc[0] = x.e = 0;
          }
          return x;
        }
        if (i == 0) {
          xc.length = ni;
          k = 1;
          ni--;
        } else {
          xc.length = ni + 1;
          k = pows10[LOG_BASE - i];
          xc[ni] = j > 0 ? mathfloor(n / pows10[d - j] % pows10[j]) * k : 0;
        }
        if (r) {
          for (; ; ) {
            if (ni == 0) {
              for (i = 1, j = xc[0]; j >= 10; j /= 10, i++) ;
              j = xc[0] += k;
              for (k = 1; j >= 10; j /= 10, k++) ;
              if (i != k) {
                x.e++;
                if (xc[0] == BASE) xc[0] = 1;
              }
              break;
            } else {
              xc[ni] += k;
              if (xc[ni] != BASE) break;
              xc[ni--] = 0;
              k = 1;
            }
          }
        }
        for (i = xc.length; xc[--i] === 0; xc.pop()) ;
      }
      if (x.e > MAX_EXP) {
        x.c = x.e = null;
      } else if (x.e < MIN_EXP) {
        x.c = [x.e = 0];
      }
    }
    return x;
  }
  function valueOf(n) {
    var str, e = n.e;
    if (e === null) return n.toString();
    str = coeffToString(n.c);
    str = e <= TO_EXP_NEG || e >= TO_EXP_POS ? toExponential(str, e) : toFixedPoint(str, e, "0");
    return n.s < 0 ? "-" + str : str;
  }
  P2.absoluteValue = P2.abs = function() {
    var x = new BigNumber3(this);
    if (x.s < 0) x.s = 1;
    return x;
  };
  P2.comparedTo = function(y, b) {
    return compare(this, new BigNumber3(y, b));
  };
  P2.decimalPlaces = P2.dp = function(dp, rm) {
    var c, n, v, x = this;
    if (dp != null) {
      return round(
        new BigNumber3(x),
        intCheck(dp, -MAX, MAX) + x.e + 1,
        rm == null ? ROUNDING_MODE : intCheck(rm, 0, 8)
      );
    }
    if (!(c = x.c)) return null;
    n = ((v = c.length - 1) - bitFloor(this.e / LOG_BASE)) * LOG_BASE;
    if (v = c[v]) for (; v % 10 == 0; v /= 10, n--) ;
    if (n < 0) n = 0;
    return n;
  };
  P2.dividedBy = P2.div = function(y, b) {
    return div(this, new BigNumber3(y, b), DECIMAL_PLACES, ROUNDING_MODE);
  };
  P2.dividedToIntegerBy = P2.idiv = function(y, b) {
    return div(this, new BigNumber3(y, b), 0, 1);
  };
  P2.exponentiatedBy = P2.pow = function(n, m) {
    var half, isModExp, i, k, more, nIsBig, nIsNeg, nIsOdd, y, x = this;
    n = new BigNumber3(n);
    if (n.c && !n.isInteger()) {
      throw Error(bignumberError + "Exponent not an integer: " + valueOf(n));
    }
    if (m != null) m = new BigNumber3(m);
    nIsBig = n.e > 14;
    if (!x.c || !x.c[0] || x.c[0] == 1 && !x.e && x.c.length == 1 || !n.c || !n.c[0]) {
      y = new BigNumber3(Math.pow(+valueOf(x), nIsBig ? n.s * (2 - isOdd(n)) : +valueOf(n)));
      return m ? y.mod(m) : y;
    }
    nIsNeg = n.s < 0;
    if (m) {
      if (m.c ? !m.c[0] : !m.s) return new BigNumber3(NaN);
      isModExp = !nIsNeg && x.isInteger() && m.isInteger();
      if (isModExp) x = x.mod(m);
    } else if (n.e > 9 && (x.e > 0 || x.e < -1 || (x.e == 0 ? x.c[0] > 1 || nIsBig && x.c[1] >= 24e7 : x.c[0] < 8e13 || nIsBig && x.c[0] <= 9999975e7))) {
      k = x.s < 0 && isOdd(n) ? -0 : 0;
      if (x.e > -1) k = 1 / k;
      return new BigNumber3(nIsNeg ? 1 / k : k);
    } else if (POW_PRECISION) {
      k = mathceil(POW_PRECISION / LOG_BASE + 2);
    }
    if (nIsBig) {
      half = new BigNumber3(0.5);
      if (nIsNeg) n.s = 1;
      nIsOdd = isOdd(n);
    } else {
      i = Math.abs(+valueOf(n));
      nIsOdd = i % 2;
    }
    y = new BigNumber3(ONE2);
    for (; ; ) {
      if (nIsOdd) {
        y = y.times(x);
        if (!y.c) break;
        if (k) {
          if (y.c.length > k) y.c.length = k;
        } else if (isModExp) {
          y = y.mod(m);
        }
      }
      if (i) {
        i = mathfloor(i / 2);
        if (i === 0) break;
        nIsOdd = i % 2;
      } else {
        n = n.times(half);
        round(n, n.e + 1, 1);
        if (n.e > 14) {
          nIsOdd = isOdd(n);
        } else {
          i = +valueOf(n);
          if (i === 0) break;
          nIsOdd = i % 2;
        }
      }
      x = x.times(x);
      if (k) {
        if (x.c && x.c.length > k) x.c.length = k;
      } else if (isModExp) {
        x = x.mod(m);
      }
    }
    if (isModExp) return y;
    if (nIsNeg) y = ONE2.div(y);
    return m ? y.mod(m) : k ? round(y, POW_PRECISION, ROUNDING_MODE, more) : y;
  };
  P2.integerValue = function(rm) {
    var n = new BigNumber3(this);
    return round(n, n.e + 1, rm == null ? ROUNDING_MODE : intCheck(rm, 0, 8));
  };
  P2.isEqualTo = P2.eq = function(y, b) {
    return compare(this, new BigNumber3(y, b)) === 0;
  };
  P2.isFinite = function() {
    return !!this.c;
  };
  P2.isGreaterThan = P2.gt = function(y, b) {
    return compare(this, new BigNumber3(y, b)) > 0;
  };
  P2.isGreaterThanOrEqualTo = P2.gte = function(y, b) {
    return (b = compare(this, new BigNumber3(y, b))) === 1 || b === 0;
  };
  P2.isInteger = function() {
    return !!this.c && bitFloor(this.e / LOG_BASE) > this.c.length - 2;
  };
  P2.isLessThan = P2.lt = function(y, b) {
    return compare(this, new BigNumber3(y, b)) < 0;
  };
  P2.isLessThanOrEqualTo = P2.lte = function(y, b) {
    return (b = compare(this, new BigNumber3(y, b))) === -1 || b === 0;
  };
  P2.isNaN = function() {
    return !this.s;
  };
  P2.isNegative = function() {
    return this.s < 0;
  };
  P2.isPositive = function() {
    return this.s > 0;
  };
  P2.isZero = function() {
    return !!this.c && this.c[0] == 0;
  };
  P2.minus = function(y, b) {
    var i, j, t, xLTy, x = this, a = x.s;
    y = new BigNumber3(y, b);
    b = y.s;
    if (!a || !b) return new BigNumber3(NaN);
    if (a != b) {
      y.s = -b;
      return x.plus(y);
    }
    var xe = x.e / LOG_BASE, ye = y.e / LOG_BASE, xc = x.c, yc = y.c;
    if (!xe || !ye) {
      if (!xc || !yc) return xc ? (y.s = -b, y) : new BigNumber3(yc ? x : NaN);
      if (!xc[0] || !yc[0]) {
        return yc[0] ? (y.s = -b, y) : new BigNumber3(xc[0] ? x : (
          // IEEE 754 (2008) 6.3: n - n = -0 when rounding to -Infinity
          ROUNDING_MODE == 3 ? -0 : 0
        ));
      }
    }
    xe = bitFloor(xe);
    ye = bitFloor(ye);
    xc = xc.slice();
    if (a = xe - ye) {
      if (xLTy = a < 0) {
        a = -a;
        t = xc;
      } else {
        ye = xe;
        t = yc;
      }
      t.reverse();
      for (b = a; b--; t.push(0)) ;
      t.reverse();
    } else {
      j = (xLTy = (a = xc.length) < (b = yc.length)) ? a : b;
      for (a = b = 0; b < j; b++) {
        if (xc[b] != yc[b]) {
          xLTy = xc[b] < yc[b];
          break;
        }
      }
    }
    if (xLTy) {
      t = xc;
      xc = yc;
      yc = t;
      y.s = -y.s;
    }
    b = (j = yc.length) - (i = xc.length);
    if (b > 0) for (; b--; xc[i++] = 0) ;
    b = BASE - 1;
    for (; j > a; ) {
      if (xc[--j] < yc[j]) {
        for (i = j; i && !xc[--i]; xc[i] = b) ;
        --xc[i];
        xc[j] += BASE;
      }
      xc[j] -= yc[j];
    }
    for (; xc[0] == 0; xc.splice(0, 1), --ye) ;
    if (!xc[0]) {
      y.s = ROUNDING_MODE == 3 ? -1 : 1;
      y.c = [y.e = 0];
      return y;
    }
    return normalise(y, xc, ye);
  };
  P2.modulo = P2.mod = function(y, b) {
    var q, s, x = this;
    y = new BigNumber3(y, b);
    if (!x.c || !y.s || y.c && !y.c[0]) {
      return new BigNumber3(NaN);
    } else if (!y.c || x.c && !x.c[0]) {
      return new BigNumber3(x);
    }
    if (MODULO_MODE == 9) {
      s = y.s;
      y.s = 1;
      q = div(x, y, 0, 3);
      y.s = s;
      q.s *= s;
    } else {
      q = div(x, y, 0, MODULO_MODE);
    }
    y = x.minus(q.times(y));
    if (!y.c[0] && MODULO_MODE == 1) y.s = x.s;
    return y;
  };
  P2.multipliedBy = P2.times = function(y, b) {
    var c, e, i, j, k, m, xcL, xlo, xhi, ycL, ylo, yhi, zc, base, sqrtBase, x = this, xc = x.c, yc = (y = new BigNumber3(y, b)).c;
    if (!xc || !yc || !xc[0] || !yc[0]) {
      if (!x.s || !y.s || xc && !xc[0] && !yc || yc && !yc[0] && !xc) {
        y.c = y.e = y.s = null;
      } else {
        y.s *= x.s;
        if (!xc || !yc) {
          y.c = y.e = null;
        } else {
          y.c = [0];
          y.e = 0;
        }
      }
      return y;
    }
    e = bitFloor(x.e / LOG_BASE) + bitFloor(y.e / LOG_BASE);
    y.s *= x.s;
    xcL = xc.length;
    ycL = yc.length;
    if (xcL < ycL) {
      zc = xc;
      xc = yc;
      yc = zc;
      i = xcL;
      xcL = ycL;
      ycL = i;
    }
    for (i = xcL + ycL, zc = []; i--; zc.push(0)) ;
    base = BASE;
    sqrtBase = SQRT_BASE;
    for (i = ycL; --i >= 0; ) {
      c = 0;
      ylo = yc[i] % sqrtBase;
      yhi = yc[i] / sqrtBase | 0;
      for (k = xcL, j = i + k; j > i; ) {
        xlo = xc[--k] % sqrtBase;
        xhi = xc[k] / sqrtBase | 0;
        m = yhi * xlo + xhi * ylo;
        xlo = ylo * xlo + m % sqrtBase * sqrtBase + zc[j] + c;
        c = (xlo / base | 0) + (m / sqrtBase | 0) + yhi * xhi;
        zc[j--] = xlo % base;
      }
      zc[j] = c;
    }
    if (c) {
      ++e;
    } else {
      zc.splice(0, 1);
    }
    return normalise(y, zc, e);
  };
  P2.negated = function() {
    var x = new BigNumber3(this);
    x.s = -x.s || null;
    return x;
  };
  P2.plus = function(y, b) {
    var t, x = this, a = x.s;
    y = new BigNumber3(y, b);
    b = y.s;
    if (!a || !b) return new BigNumber3(NaN);
    if (a != b) {
      y.s = -b;
      return x.minus(y);
    }
    var xe = x.e / LOG_BASE, ye = y.e / LOG_BASE, xc = x.c, yc = y.c;
    if (!xe || !ye) {
      if (!xc || !yc) return new BigNumber3(a / 0);
      if (!xc[0] || !yc[0]) return yc[0] ? y : new BigNumber3(xc[0] ? x : a * 0);
    }
    xe = bitFloor(xe);
    ye = bitFloor(ye);
    xc = xc.slice();
    if (a = xe - ye) {
      if (a > 0) {
        ye = xe;
        t = yc;
      } else {
        a = -a;
        t = xc;
      }
      t.reverse();
      for (; a--; t.push(0)) ;
      t.reverse();
    }
    a = xc.length;
    b = yc.length;
    if (a - b < 0) {
      t = yc;
      yc = xc;
      xc = t;
      b = a;
    }
    for (a = 0; b; ) {
      a = (xc[--b] = xc[b] + yc[b] + a) / BASE | 0;
      xc[b] = BASE === xc[b] ? 0 : xc[b] % BASE;
    }
    if (a) {
      xc = [a].concat(xc);
      ++ye;
    }
    return normalise(y, xc, ye);
  };
  P2.precision = P2.sd = function(sd, rm) {
    var c, n, v, x = this;
    if (sd != null && sd !== !!sd) {
      return round(
        new BigNumber3(x),
        intCheck(sd, 1, MAX),
        rm == null ? ROUNDING_MODE : intCheck(rm, 0, 8)
      );
    }
    if (!(c = x.c)) return null;
    v = c.length - 1;
    n = v * LOG_BASE + 1;
    if (v = c[v]) {
      for (; v % 10 == 0; v /= 10, n--) ;
      for (v = c[0]; v >= 10; v /= 10, n++) ;
    }
    if (sd && x.e + 1 > n) n = x.e + 1;
    return n;
  };
  P2.shiftedBy = function(k) {
    return this.times("1e" + intCheck(k, -MAX_SAFE_INTEGER, MAX_SAFE_INTEGER));
  };
  P2.squareRoot = P2.sqrt = function() {
    var m, n, r, rep, t, x = this, c = x.c, s = x.s, e = x.e, dp = DECIMAL_PLACES + 4, half = new BigNumber3("0.5");
    if (s !== 1 || !c || !c[0]) {
      return new BigNumber3(!s || s < 0 && (!c || c[0]) ? NaN : c ? x : 1 / 0);
    }
    s = Math.sqrt(+valueOf(x));
    if (s == 0 || s == 1 / 0) {
      n = coeffToString(c);
      if ((n.length + e) % 2 == 0) n += "0";
      s = Math.sqrt(+n);
      e = bitFloor((e + 1) / 2) - (e < 0 || e % 2);
      if (s == 1 / 0) {
        n = "5e" + e;
      } else {
        n = s.toExponential();
        n = n.slice(0, n.indexOf("e") + 1) + e;
      }
      r = new BigNumber3(n);
    } else {
      r = new BigNumber3(s + "");
    }
    if (r.c[0]) {
      e = r.e;
      s = e + dp;
      if (s < 3) s = 0;
      for (; ; ) {
        t = r;
        r = half.times(t.plus(div(x, t, dp, 1)));
        if (coeffToString(t.c).slice(0, s) === (n = coeffToString(r.c)).slice(0, s)) {
          if (r.e < e) --s;
          n = n.slice(s - 3, s + 1);
          if (n == "9999" || !rep && n == "4999") {
            if (!rep) {
              round(t, t.e + DECIMAL_PLACES + 2, 0);
              if (t.times(t).eq(x)) {
                r = t;
                break;
              }
            }
            dp += 4;
            s += 4;
            rep = 1;
          } else {
            if (!+n || !+n.slice(1) && n.charAt(0) == "5") {
              round(r, r.e + DECIMAL_PLACES + 2, 1);
              m = !r.times(r).eq(x);
            }
            break;
          }
        }
      }
    }
    return round(r, r.e + DECIMAL_PLACES + 1, ROUNDING_MODE, m);
  };
  if (typeof BigInt == "function") {
    P2.toBigInt = function(rm) {
      var x = this;
      if (!x.c) return null;
      return BigInt(format(x, x.e + 1, rm));
    };
  }
  P2.toExponential = function(dp, rm) {
    return format(this, dp == null ? dp : intCheck(dp, 0, MAX) + 1, rm, 1);
  };
  P2.toFixed = function(dp, rm) {
    return format(this, dp == null ? dp : intCheck(dp, -MAX, MAX) + this.e + 1, rm);
  };
  P2.toFormat = function(dp, rm, options) {
    var isNeg, min, max, str, x = this;
    if (options == null) {
      options = FORMAT;
      if (dp != null) {
        if (rm != null) {
          if (typeof rm == "object") {
            options = resolveFormatOptions(rm);
            rm = null;
          }
        } else if (typeof dp == "object" && !isArray(dp)) {
          options = resolveFormatOptions(dp);
          dp = rm = null;
        }
      }
    } else if (typeof options != "object") {
      throw Error(bignumberError + "Argument not an object: " + options);
    } else {
      options = resolveFormatOptions(options);
    }
    if (dp != null) {
      if (isArray(dp) && dp.length <= 2) {
        min = dp[0];
        max = dp[1];
        dp = x.dp();
        if (max != null && dp > intCheck(max, 0, MAX)) dp = max;
        if (min != null && intCheck(min, 0, MAX) !== 0) {
          if (max != null && min > max) {
            throw Error(bignumberError + "Minimum must not exceed maximum");
          }
          if (dp < min) dp = min;
        }
      } else {
        intCheck(dp, -MAX, MAX);
      }
    }
    str = x.toFixed(dp, rm);
    isNeg = str.charCodeAt(0) === 45;
    if (isNeg) str = str.slice(1);
    if (x.c) {
      var i, arr = str.split("."), g1 = +options.groupSize, g2 = +options.secondaryGroupSize, groupSeparator = options.groupSeparator || "", intPart = arr[0], fractionPart = arr[1], len = intPart.length;
      if (g2) {
        i = g1;
        g1 = g2;
        g2 = i;
        len -= i;
      }
      if (g1 > 0 && len > 0) {
        i = len % g1 || g1;
        str = intPart.substr(0, i);
        for (; i < len; i += g1) {
          str += groupSeparator + intPart.substr(i, g1);
        }
        if (g2 > 0) str += groupSeparator + intPart.slice(i);
      } else {
        str = intPart;
      }
      if (fractionPart) {
        i = +options.fractionGroupSize;
        if (i) {
          fractionPart = fractionPart.replace(
            new RegExp("\\d{" + i + "}\\B", "g"),
            "$&" + (options.fractionGroupSeparator || "")
          );
        }
        str += (options.decimalSeparator || "") + fractionPart;
      }
    }
    return (options.prefix || "") + (isNeg ? options.negativeSign || "" : x.s > 0 ? options.positiveSign || "" : "") + str + (options.suffix || "");
  };
  P2.toFraction = function(md) {
    var d, d0, d1, d2, e, exp, n, n0, n1, q, r, s, xd, xn, x = this, xc = x.c;
    if (md != null) {
      n = new BigNumber3(md);
      if (!n.isInteger() && (n.c || n.s !== 1) || n.lt(ONE2)) {
        throw Error(bignumberError + "Argument " + (n.isInteger() ? "out of range: " : "not an integer: ") + valueOf(n));
      }
    }
    if (!xc) {
      return [new BigNumber3(x.s || 0), new BigNumber3(0)];
    }
    d = new BigNumber3(ONE2);
    n1 = d0 = new BigNumber3(ONE2);
    d1 = n0 = new BigNumber3(ONE2);
    s = coeffToString(xc);
    e = d.e = s.length - x.e - 1;
    d.c[0] = POWS_TEN[(exp = e % LOG_BASE) < 0 ? LOG_BASE + exp : exp];
    md = !md || n.comparedTo(d) > 0 ? e > 0 ? d : n1 : n;
    exp = MAX_EXP;
    MAX_EXP = 1 / 0;
    n = new BigNumber3(s);
    xn = n;
    xd = d;
    n0.c[0] = 0;
    for (; ; ) {
      q = div(n, d, 0, 1);
      d2 = d0.plus(q.times(d1));
      if (d2.comparedTo(md) == 1) break;
      d0 = d1;
      d1 = d2;
      n1 = n0.plus(q.times(d2 = n1));
      n0 = d2;
      d = n.minus(q.times(d2 = d));
      n = d2;
    }
    d2 = div(md.minus(d0), d1, 0, 1);
    n0 = n0.plus(d2.times(n1));
    d0 = d0.plus(d2.times(d1));
    r = n1.times(xd).minus(xn.times(d1)).abs().times(d0).comparedTo(
      n0.times(xd).minus(xn.times(d0)).abs().times(d1)
    ) < 1 ? [n1, d1] : [n0, d0];
    r[0].s = x.s;
    MAX_EXP = exp;
    return r;
  };
  P2.toNumber = function() {
    return +valueOf(this);
  };
  P2.toObject = function() {
    var x = this;
    return {
      c: x.c ? x.c.slice() : null,
      e: x.e,
      s: x.s
    };
  };
  P2.toPrecision = function(sd, rm) {
    return format(this, sd == null ? sd : intCheck(sd, 1, MAX), rm, 2);
  };
  P2.toString = function(b) {
    var str, n = this, s = n.s, e = n.e;
    if (e === null) {
      if (s) {
        str = "Infinity";
        if (s < 0) str = "-" + str;
      } else {
        str = "NaN";
      }
    } else {
      if (b == null) {
        str = e <= TO_EXP_NEG || e >= TO_EXP_POS ? toExponential(coeffToString(n.c), e) : toFixedPoint(coeffToString(n.c), e, "0");
      } else {
        intCheck(b, 2, ALPHABET.length, "Base");
        str = convertBase(toFixedPoint(coeffToString(n.c), e, "0"), 10, b, s, true);
      }
      if (s < 0 && n.c[0]) str = "-" + str;
    }
    return str;
  };
  P2.valueOf = P2.toJSON = function() {
    return valueOf(this);
  };
  P2._isBigNumber = true;
  if (configObject != null) BigNumber3.set(configObject);
  return BigNumber3;
}
function bitFloor(n) {
  var i = n | 0;
  return n > 0 || n === i ? i : i - 1;
}
function coeffToString(a) {
  var s, z, i = 1, j = a.length, r = a[0] + "";
  for (; i < j; ) {
    s = a[i++] + "";
    z = LOG_BASE - s.length;
    for (; z--; s = "0" + s) ;
    r += s;
  }
  for (j = r.length; r.charCodeAt(--j) === 48; ) ;
  return r.slice(0, j + 1 || 1);
}
function compare(x, y) {
  var a, b, xc = x.c, yc = y.c, i = x.s, j = y.s, k = x.e, l = y.e;
  if (!i || !j) return null;
  a = xc && !xc[0];
  b = yc && !yc[0];
  if (a || b) return a ? b ? 0 : -j : i;
  if (i != j) return i;
  a = i < 0;
  b = k == l;
  if (!xc || !yc) return b ? 0 : !xc ^ a ? 1 : -1;
  if (!b) return k > l ^ a ? 1 : -1;
  j = (k = xc.length) < (l = yc.length) ? k : l;
  for (i = 0; i < j; i++) if (xc[i] != yc[i]) return xc[i] > yc[i] ^ a ? 1 : -1;
  return k == l ? 0 : k > l ^ a ? 1 : -1;
}
function intCheck(n, min, max, name) {
  if (n < min || n > max || n !== mathfloor(n)) {
    throw Error(bignumberError + (name || "Argument") + (typeof n == "number" ? n < min || n > max ? " out of range: " : " not an integer: " : " not a primitive number: ") + String(n));
  }
  return n;
}
function isArray(obj) {
  return {}.toString.call(obj) == "[object Array]";
}
function isOdd(n) {
  var k = n.c.length - 1;
  return bitFloor(n.e / LOG_BASE) == k && n.c[k] % 2 != 0;
}
function toExponential(str, e) {
  return (str.length > 1 ? str.charAt(0) + "." + str.slice(1) : str) + (e < 0 ? "e" : "e+") + e;
}
function toFixedPoint(str, e, z) {
  var len, zs;
  if (e < 0) {
    for (zs = z + "."; ++e; zs += z) ;
    str = zs + str;
  } else {
    len = str.length;
    if (++e > len) {
      for (zs = z, e -= len; --e; zs += z) ;
      str += zs;
    } else if (e < len) {
      str = str.slice(0, e) + "." + str.slice(e);
    }
  }
  return str;
}
var bignumber_default = BigNumber;

// node_modules/@stellar/stellar-sdk/lib/esm/base/util/bignumber.js
var BigNumber2 = bignumber_default.clone({ STRICT: true });

// node_modules/@stellar/stellar-sdk/lib/esm/base/util/continued_fraction.js
var MAX_INT = (1 << 31 >>> 0) - 1;
var MAX_INT_BN = new BigNumber2(MAX_INT);
function best_r(rawNumber) {
  let number = new BigNumber2(rawNumber);
  let a;
  let f;
  const fractions = [
    [new BigNumber2(0), new BigNumber2(1)],
    [new BigNumber2(1), new BigNumber2(0)]
  ];
  let i = 2;
  while (true) {
    if (number.gt(MAX_INT)) {
      break;
    }
    a = number.integerValue(BigNumber2.ROUND_FLOOR);
    f = number.minus(a);
    const prev1 = fractions[i - 1];
    const prev2 = fractions[i - 2];
    if (!prev1 || !prev2) {
      throw new Error(
        `Continued fraction approximation failed: missing fraction elements at indices ${i - 1} and/or ${i - 2}`
      );
    }
    const h = a.times(prev1[0]).plus(prev2[0]);
    const k = a.times(prev1[1]).plus(prev2[1]);
    if (h.gt(MAX_INT) || k.gt(MAX_INT)) {
      break;
    }
    fractions.push([h, k]);
    if (f.eq(0)) {
      break;
    }
    number = new BigNumber2(1).div(f);
    i += 1;
  }
  const lastFraction = fractions[fractions.length - 1];
  if (!lastFraction) {
    throw new Error(
      "Missing last fraction element in continued fraction approximation"
    );
  }
  const [n, d] = lastFraction;
  if (n.isZero() || d.isZero()) {
    const input = new BigNumber2(rawNumber);
    if (input.isZero()) {
      throw new Error("Couldn't find approximation");
    }
    const prev1 = fractions[fractions.length - 1];
    const prev2 = fractions[fractions.length - 2];
    if (prev1 && prev2) {
      let aMax = MAX_INT_BN;
      if (prev1[0].gt(0)) {
        aMax = BigNumber2.min(
          aMax,
          MAX_INT_BN.minus(prev2[0]).div(prev1[0]).integerValue(BigNumber2.ROUND_FLOOR)
        );
      }
      if (prev1[1].gt(0)) {
        aMax = BigNumber2.min(
          aMax,
          MAX_INT_BN.minus(prev2[1]).div(prev1[1]).integerValue(BigNumber2.ROUND_FLOOR)
        );
      }
      if (aMax.gte(1)) {
        const hn = aMax.times(prev1[0]).plus(prev2[0]);
        const kn = aMax.times(prev1[1]).plus(prev2[1]);
        if (!hn.isZero() && !kn.isZero()) {
          return [hn.toNumber(), kn.toNumber()];
        }
      }
    }
    throw new Error("Couldn't find approximation");
  }
  return [n.toNumber(), d.toNumber()];
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/util/operations.js
var ONE = 1e7;
var MAX_INT64 = "9223372036854775807";
function setSourceAccount(opAttributes, opts) {
  if (opts.source) {
    try {
      opAttributes.sourceAccount = decodeAddressToMuxedAccount(opts.source);
    } catch {
      throw new Error("Source address is invalid");
    }
  }
}
function checkUnsignedIntValue(name, value, isValidFunction = null) {
  if (typeof value === "undefined") {
    return void 0;
  }
  const numValue = typeof value === "string" ? value.trim() === "" ? NaN : Number(value) : value;
  if (typeof numValue !== "number" || !Number.isFinite(numValue) || numValue % 1 !== 0) {
    throw new Error(`${name} value is invalid`);
  }
  if (numValue < 0) {
    throw new Error(`${name} value must be unsigned`);
  }
  if (!isValidFunction || isValidFunction(numValue, name)) {
    return numValue;
  }
  throw new Error(`${name} value is invalid`);
}
function toXdrAmount(value) {
  const amount = new BigNumber2(value).times(ONE);
  return Int64.fromString(amount.toString());
}
function toXdrOfferId(offerId) {
  if (offerId === void 0) {
    return Int64.fromString("0");
  }
  let value;
  if (typeof offerId === "number") {
    if (!Number.isSafeInteger(offerId) || offerId < 0) {
      throw new Error(
        "offerId must be a non-negative safe integer; pass a larger ID as a bigint or a decimal string"
      );
    }
    value = BigInt(offerId);
  } else if (typeof offerId === "bigint") {
    if (offerId < 0n) {
      throw new Error("offerId must not be negative");
    }
    value = offerId;
  } else if (typeof offerId === "string") {
    if (offerId.length > 22) {
      throw new Error("offerId must have at most 22 digits");
    }
    if (!/^\d+$/.test(offerId)) {
      throw new Error("offerId must be a string of decimal digits");
    }
    value = BigInt(offerId);
  } else {
    throw new Error(
      "offerId must be a number, a bigint, or a string of decimal digits"
    );
  }
  if (value > Int64.MAX_VALUE) {
    throw new Error(`offerId must not exceed ${Int64.MAX_VALUE}`);
  }
  return Int64.fromString(value.toString());
}
function fromXdrAmount(value) {
  return new BigNumber2(value.toString()).div(ONE).toFixed(7);
}
function fromXdrPrice(price) {
  const n = new BigNumber2(price.n);
  return n.div(new BigNumber2(price.d)).toString();
}
function toXdrPrice(price) {
  let xdrObject;
  if (typeof price === "object" && "n" in price && "d" in price) {
    xdrObject = new Price(price);
  } else {
    const priceBN = new BigNumber2(price);
    if (!priceBN.gt(0) || !priceBN.isFinite()) {
      throw new Error("price must be positive");
    }
    const approx = best_r(price);
    xdrObject = new Price({
      n: parseInt(String(approx[0]), 10),
      d: parseInt(String(approx[1]), 10)
    });
  }
  if (xdrObject.n <= 0 || xdrObject.d <= 0) {
    throw new Error("price must be positive");
  }
  return xdrObject;
}
function isValidAmount(value, allowZero = false) {
  if (typeof value !== "string") {
    return false;
  }
  let amount;
  try {
    amount = new BigNumber2(value);
  } catch {
    return false;
  }
  if (
    // == 0
    !allowZero && amount.isZero() || // < 0
    amount.isNegative() || // > Max value
    amount.times(ONE).gt(new BigNumber2(MAX_INT64).toString()) || // Decimal places (max 7)
    (amount.decimalPlaces() ?? 0) > 7 || // NaN or Infinity
    amount.isNaN() || !amount.isFinite()
  ) {
    return false;
  }
  return true;
}
function constructAmountRequirementsError(arg) {
  return `${arg} argument must be of type String, represent a positive number and have at most 7 digits after the decimal`;
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/manage_sell_offer.js
function manageSellOffer(opts) {
  const selling = opts.selling.toXdrObject();
  const buying = opts.buying.toXdrObject();
  if (!isValidAmount(opts.amount, true)) {
    throw new TypeError(constructAmountRequirementsError("amount"));
  }
  const amount = toXdrAmount(opts.amount);
  if (opts.price === void 0) {
    throw new TypeError("price argument is required");
  }
  const price = toXdrPrice(opts.price);
  const offerId = toXdrOfferId(opts.offerId);
  const manageSellOfferOp = new ManageSellOfferOp({
    selling,
    buying,
    amount,
    price,
    offerId
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.manageSellOffer(manageSellOfferOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/create_passive_sell_offer.js
function createPassiveSellOffer(opts) {
  const selling = opts.selling.toXdrObject();
  const buying = opts.buying.toXdrObject();
  if (!isValidAmount(opts.amount)) {
    throw new TypeError(constructAmountRequirementsError("amount"));
  }
  const amount = toXdrAmount(opts.amount);
  if (opts.price === void 0) {
    throw new TypeError("price argument is required");
  }
  const price = toXdrPrice(opts.price);
  const createPassiveSellOfferOp = new CreatePassiveSellOfferOp({
    selling,
    buying,
    amount,
    price
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.createPassiveSellOffer(createPassiveSellOfferOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/account_merge.js
function accountMerge(opts) {
  let body;
  try {
    body = OperationBody.accountMerge(
      decodeAddressToMuxedAccount(opts.destination)
    );
  } catch {
    throw new Error("destination is invalid");
  }
  const opAttributes = {
    sourceAccount: null,
    body
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/allow_trust.js
function allowTrust(opts) {
  if (!StrKey.isValidEd25519PublicKey(opts.trustor)) {
    throw new Error("trustor is invalid");
  }
  const trustor = Keypair.fromPublicKey(opts.trustor).xdrAccountId();
  let asset;
  if (opts.assetCode.length <= 4) {
    const code = stringToUint8Array(opts.assetCode.padEnd(4, "\0"));
    asset = AssetCode.assetTypeCreditAlphanum4(new AssetCode4(code));
  } else if (opts.assetCode.length <= 12) {
    const code = stringToUint8Array(opts.assetCode.padEnd(12, "\0"));
    asset = AssetCode.assetTypeCreditAlphanum12(new AssetCode12(code));
  } else {
    throw new Error("Asset code must be 12 characters at max.");
  }
  let authorize;
  if (typeof opts.authorize === "boolean") {
    if (opts.authorize) {
      authorize = TrustLineFlags.authorizedFlag.value;
    } else {
      authorize = 0;
    }
  } else if (opts.authorize == null) {
    throw new Error("authorize is required");
  } else {
    authorize = opts.authorize;
  }
  const allowTrustOp = new AllowTrustOp({
    trustor,
    asset,
    authorize
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.allowTrust(allowTrustOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/bump_sequence.js
function bumpSequence(opts) {
  if (typeof opts.bumpTo !== "string") {
    throw new Error("bumpTo must be a string");
  }
  try {
    new BigNumber2(opts.bumpTo);
  } catch {
    throw new Error("bumpTo must be a stringified number");
  }
  const bumpTo = Int64.fromString(opts.bumpTo);
  const bumpSequenceOp = new BumpSequenceOp({ bumpTo });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.bumpSequence(bumpSequenceOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/change_trust.js
var MAX_INT642 = "9223372036854775807";
function changeTrust(opts) {
  const asset = opts.asset ?? opts.line;
  let line;
  if (asset instanceof Asset) {
    line = asset.toChangeTrustXdrObject();
  } else if (asset instanceof LiquidityPoolAsset) {
    line = asset.toXdrObject();
  } else {
    throw new TypeError("asset must be Asset or LiquidityPoolAsset");
  }
  if (opts.limit !== void 0 && !isValidAmount(opts.limit, true)) {
    throw new TypeError(constructAmountRequirementsError("limit"));
  }
  const limit = opts.limit ? toXdrAmount(opts.limit) : Int64.fromString(MAX_INT642);
  const changeTrustOp = new ChangeTrustOp({ line, limit });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.changeTrust(changeTrustOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/create_account.js
function createAccount(opts) {
  if (!StrKey.isValidEd25519PublicKey(opts.destination)) {
    throw new Error("destination is invalid");
  }
  if (!isValidAmount(opts.startingBalance, true)) {
    throw new TypeError(constructAmountRequirementsError("startingBalance"));
  }
  const createAccountOp = new CreateAccountOp({
    destination: Keypair.fromPublicKey(opts.destination).xdrAccountId(),
    startingBalance: toXdrAmount(opts.startingBalance)
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.createAccount(createAccountOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/create_claimable_balance.js
function createClaimableBalance(opts) {
  if (!(opts.asset instanceof Asset)) {
    throw new Error(
      "must provide an asset for create claimable balance operation"
    );
  }
  if (!isValidAmount(opts.amount)) {
    throw new TypeError(constructAmountRequirementsError("amount"));
  }
  if (!Array.isArray(opts.claimants) || opts.claimants.length === 0) {
    throw new Error("must provide at least one claimant");
  }
  const asset = opts.asset.toXdrObject();
  const amount = toXdrAmount(opts.amount);
  const claimants = opts.claimants.map((c) => c.toXdrObject());
  const createClaimableBalanceOp = new CreateClaimableBalanceOp({
    asset,
    amount,
    claimants
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.createClaimableBalance(createClaimableBalanceOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/claim_claimable_balance.js
function claimClaimableBalance(opts = {}) {
  validateClaimableBalanceId(opts.balanceId);
  const balanceId = ClaimableBalanceId.fromXdr(
    opts.balanceId,
    "hex"
  );
  const claimClaimableBalanceOp = new ClaimClaimableBalanceOp({
    balanceId
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.claimClaimableBalance(claimClaimableBalanceOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}
function validateClaimableBalanceId(balanceId) {
  if (typeof balanceId !== "string" || balanceId.length !== 8 + 64) {
    throw new Error("must provide a valid claimable balance id");
  }
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/clawback_claimable_balance.js
function clawbackClaimableBalance(opts = {}) {
  validateClaimableBalanceId(opts.balanceId);
  const balanceId = ClaimableBalanceId.fromXdr(
    opts.balanceId,
    "hex"
  );
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.clawbackClaimableBalance(
      new ClawbackClaimableBalanceOp({ balanceId })
    )
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/inflation.js
function inflation(opts = {}) {
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.inflation()
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/manage_data.js
function manageData(opts) {
  if (!(typeof opts.name === "string" && opts.name.length <= 64)) {
    throw new Error("name must be a string, up to 64 characters");
  }
  if (typeof opts.value !== "string" && !(opts.value instanceof Uint8Array) && opts.value !== null && opts.value !== void 0) {
    throw new Error("value must be a string, Uint8Array or null");
  }
  let dataValue;
  if (typeof opts.value === "string") {
    dataValue = stringToUint8Array(opts.value);
  } else {
    dataValue = opts.value ?? null;
  }
  if (dataValue !== null && dataValue.length > 64) {
    throw new Error("value cannot be longer that 64 bytes");
  }
  const manageDataOp = new ManageDataOp({
    dataName: opts.name,
    dataValue: dataValue === null ? null : new DataValue(Uint8Array.from(dataValue))
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.manageData(manageDataOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(
    opAttributes
  );
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/manage_buy_offer.js
function manageBuyOffer(opts) {
  const selling = opts.selling.toXdrObject();
  const buying = opts.buying.toXdrObject();
  if (!isValidAmount(opts.buyAmount, true)) {
    throw new TypeError(constructAmountRequirementsError("buyAmount"));
  }
  const buyAmount = toXdrAmount(opts.buyAmount);
  if (opts.price === void 0) {
    throw new TypeError("price argument is required");
  }
  const price = toXdrPrice(opts.price);
  const offerId = toXdrOfferId(opts.offerId);
  const manageBuyOfferOp = new ManageBuyOfferOp({
    selling,
    buying,
    buyAmount,
    price,
    offerId
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.manageBuyOffer(manageBuyOfferOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/path_payment_strict_receive.js
function pathPaymentStrictReceive(opts) {
  if (!opts.sendAsset) {
    throw new Error("Must specify a send asset");
  }
  if (!isValidAmount(opts.sendMax)) {
    throw new TypeError(constructAmountRequirementsError("sendMax"));
  }
  if (!opts.destAsset) {
    throw new Error("Must provide a destAsset for a payment operation");
  }
  if (!isValidAmount(opts.destAmount)) {
    throw new TypeError(constructAmountRequirementsError("destAmount"));
  }
  let destination;
  try {
    destination = decodeAddressToMuxedAccount(opts.destination);
  } catch {
    throw new Error("destination is invalid");
  }
  const path = opts.path ? opts.path : [];
  const paymentOp = new PathPaymentStrictReceiveOp({
    sendAsset: opts.sendAsset.toXdrObject(),
    sendMax: toXdrAmount(opts.sendMax),
    destination,
    destAsset: opts.destAsset.toXdrObject(),
    destAmount: toXdrAmount(opts.destAmount),
    path: path.map((x) => x.toXdrObject())
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.pathPaymentStrictReceive(paymentOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/path_payment_strict_send.js
function pathPaymentStrictSend(opts) {
  if (!opts.sendAsset) {
    throw new Error("Must specify a send asset");
  }
  if (!isValidAmount(opts.sendAmount)) {
    throw new TypeError(constructAmountRequirementsError("sendAmount"));
  }
  if (!opts.destAsset) {
    throw new Error("Must provide a destAsset for a payment operation");
  }
  if (!isValidAmount(opts.destMin)) {
    throw new TypeError(constructAmountRequirementsError("destMin"));
  }
  const sendAsset = opts.sendAsset.toXdrObject();
  const sendAmount = toXdrAmount(opts.sendAmount);
  let destination;
  try {
    destination = decodeAddressToMuxedAccount(opts.destination);
  } catch {
    throw new Error("destination is invalid");
  }
  const destAsset = opts.destAsset.toXdrObject();
  const destMin = toXdrAmount(opts.destMin);
  const path = (opts.path ?? []).map((x) => x.toXdrObject());
  const payment2 = new PathPaymentStrictSendOp({
    sendAsset,
    sendAmount,
    destination,
    destAsset,
    destMin,
    path
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.pathPaymentStrictSend(payment2)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/payment.js
function payment(opts) {
  if (!opts.asset) {
    throw new Error("Must provide an asset for a payment operation");
  }
  if (!isValidAmount(opts.amount)) {
    throw new TypeError(constructAmountRequirementsError("amount"));
  }
  let destination;
  try {
    destination = decodeAddressToMuxedAccount(opts.destination);
  } catch {
    throw new Error("destination is invalid");
  }
  const paymentOp = new PaymentOp({
    destination,
    asset: opts.asset.toXdrObject(),
    amount: toXdrAmount(opts.amount)
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.payment(paymentOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/set_options.js
function weightCheckFunction(value, name) {
  if (value >= 0 && value <= 255) {
    return true;
  }
  throw new Error(`${name} value must be between 0 and 255`);
}
function setOptions(opts) {
  let inflationDest = null;
  if (opts.inflationDest) {
    if (!StrKey.isValidEd25519PublicKey(opts.inflationDest)) {
      throw new Error("inflationDest is invalid");
    }
    inflationDest = Keypair.fromPublicKey(opts.inflationDest).xdrAccountId();
  }
  const clearFlags = checkUnsignedIntValue("clearFlags", opts.clearFlags) ?? null;
  const setFlags = checkUnsignedIntValue("setFlags", opts.setFlags) ?? null;
  const masterWeight = checkUnsignedIntValue(
    "masterWeight",
    opts.masterWeight,
    weightCheckFunction
  ) ?? null;
  const lowThreshold = checkUnsignedIntValue(
    "lowThreshold",
    opts.lowThreshold,
    weightCheckFunction
  ) ?? null;
  const medThreshold = checkUnsignedIntValue(
    "medThreshold",
    opts.medThreshold,
    weightCheckFunction
  ) ?? null;
  const highThreshold = checkUnsignedIntValue(
    "highThreshold",
    opts.highThreshold,
    weightCheckFunction
  ) ?? null;
  if (opts.homeDomain !== void 0 && typeof opts.homeDomain !== "string") {
    throw new TypeError("homeDomain argument must be of type String");
  }
  const homeDomain = opts.homeDomain;
  let signer = null;
  if (opts.signer) {
    const weight = checkUnsignedIntValue(
      "signer.weight",
      opts.signer.weight,
      weightCheckFunction
    );
    let key;
    let setValues = 0;
    if (opts.signer.ed25519PublicKey) {
      if (!StrKey.isValidEd25519PublicKey(opts.signer.ed25519PublicKey)) {
        throw new Error("signer.ed25519PublicKey is invalid.");
      }
      const rawKey = StrKey.decodeEd25519PublicKey(
        opts.signer.ed25519PublicKey
      );
      key = SignerKey$1.signerKeyTypeEd25519(rawKey);
      setValues += 1;
    }
    if (opts.signer.preAuthTx) {
      let preAuthTx;
      if (typeof opts.signer.preAuthTx === "string") {
        preAuthTx = hexToUint8Array(opts.signer.preAuthTx);
      } else {
        preAuthTx = opts.signer.preAuthTx;
      }
      if (!(preAuthTx instanceof Uint8Array && preAuthTx.length === 32)) {
        throw new Error("signer.preAuthTx must be 32 bytes Uint8Array.");
      }
      key = SignerKey$1.signerKeyTypePreAuthTx(preAuthTx);
      setValues += 1;
    }
    if (opts.signer.sha256Hash) {
      let sha256Hash;
      if (typeof opts.signer.sha256Hash === "string") {
        sha256Hash = hexToUint8Array(opts.signer.sha256Hash);
      } else {
        sha256Hash = opts.signer.sha256Hash;
      }
      if (!(sha256Hash instanceof Uint8Array && sha256Hash.length === 32)) {
        throw new Error("signer.sha256Hash must be 32 bytes Uint8Array.");
      }
      key = SignerKey$1.signerKeyTypeHashX(sha256Hash);
      setValues += 1;
    }
    if (opts.signer.ed25519SignedPayload) {
      if (!StrKey.isValidSignedPayload(opts.signer.ed25519SignedPayload)) {
        throw new Error("signer.ed25519SignedPayload is invalid.");
      }
      const rawKey = StrKey.decodeSignedPayload(
        opts.signer.ed25519SignedPayload
      );
      const signedPayloadXdr = SignerKeyEd25519SignedPayload.fromXdr(rawKey);
      key = SignerKey$1.signerKeyTypeEd25519SignedPayload(signedPayloadXdr);
      setValues += 1;
    }
    if (setValues !== 1) {
      throw new Error(
        "Signer object must contain exactly one of signer.ed25519PublicKey, signer.sha256Hash, signer.preAuthTx, or signer.ed25519SignedPayload."
      );
    }
    if (weight === void 0) {
      throw new Error("signer weight is required.");
    }
    if (key === void 0) {
      throw new Error("signer key is required.");
    }
    signer = new Signer({ key, weight });
  }
  const setOptionsOp = new SetOptionsOp({
    inflationDest,
    clearFlags,
    setFlags,
    masterWeight,
    lowThreshold,
    medThreshold,
    highThreshold,
    homeDomain: homeDomain ?? null,
    signer
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.setOptions(setOptionsOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/begin_sponsoring_future_reserves.js
function beginSponsoringFutureReserves(opts) {
  if (!StrKey.isValidEd25519PublicKey(opts.sponsoredId)) {
    throw new Error("sponsoredId is invalid");
  }
  const op = new BeginSponsoringFutureReservesOp({
    sponsoredId: Keypair.fromPublicKey(opts.sponsoredId).xdrAccountId()
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.beginSponsoringFutureReserves(op)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/end_sponsoring_future_reserves.js
function endSponsoringFutureReserves(opts = {}) {
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.endSponsoringFutureReserves()
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/revoke_sponsorship.js
function revokeAccountSponsorship(opts = {}) {
  if (!StrKey.isValidEd25519PublicKey(opts.account)) {
    throw new Error("account is invalid");
  }
  const ledgerKey = LedgerKey.account(
    new LedgerKeyAccount({
      accountId: Keypair.fromPublicKey(opts.account).xdrAccountId()
    })
  );
  const op = RevokeSponsorshipOp.revokeSponsorshipLedgerEntry(ledgerKey);
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.revokeSponsorship(op)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}
function revokeTrustlineSponsorship(opts = {}) {
  if (!StrKey.isValidEd25519PublicKey(opts.account)) {
    throw new Error("account is invalid");
  }
  let asset;
  if (opts.asset instanceof Asset) {
    asset = opts.asset.toTrustLineXdrObject();
  } else if (opts.asset instanceof LiquidityPoolId) {
    asset = opts.asset.toXdrObject();
  } else {
    throw new TypeError("asset must be an Asset or LiquidityPoolId");
  }
  const ledgerKey = LedgerKey.trustline(
    new LedgerKeyTrustLine({
      accountId: Keypair.fromPublicKey(opts.account).xdrAccountId(),
      asset
    })
  );
  const op = RevokeSponsorshipOp.revokeSponsorshipLedgerEntry(ledgerKey);
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.revokeSponsorship(op)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}
function revokeOfferSponsorship(opts = {}) {
  if (!StrKey.isValidEd25519PublicKey(opts.seller)) {
    throw new Error("seller is invalid");
  }
  if (opts.offerId === void 0) {
    throw new Error("offerId is invalid");
  }
  const ledgerKey = LedgerKey.offer(
    new LedgerKeyOffer({
      sellerId: Keypair.fromPublicKey(opts.seller).xdrAccountId(),
      offerId: toXdrOfferId(opts.offerId)
    })
  );
  const op = RevokeSponsorshipOp.revokeSponsorshipLedgerEntry(ledgerKey);
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.revokeSponsorship(op)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}
function revokeDataSponsorship(opts = {}) {
  if (!StrKey.isValidEd25519PublicKey(opts.account)) {
    throw new Error("account is invalid");
  }
  if (typeof opts.name !== "string" || opts.name.length > 64) {
    throw new Error("name must be a string, up to 64 characters");
  }
  const ledgerKey = LedgerKey.data(
    new LedgerKeyData({
      accountId: Keypair.fromPublicKey(opts.account).xdrAccountId(),
      dataName: opts.name
    })
  );
  const op = RevokeSponsorshipOp.revokeSponsorshipLedgerEntry(ledgerKey);
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.revokeSponsorship(op)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}
function revokeClaimableBalanceSponsorship(opts = {}) {
  if (typeof opts.balanceId !== "string") {
    throw new Error("balanceId is invalid");
  }
  const ledgerKey = LedgerKey.claimableBalance(
    new LedgerKeyClaimableBalance({
      balanceId: ClaimableBalanceId.fromXdr(opts.balanceId, "hex")
    })
  );
  const op = RevokeSponsorshipOp.revokeSponsorshipLedgerEntry(ledgerKey);
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.revokeSponsorship(op)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}
function revokeLiquidityPoolSponsorship(opts = {}) {
  if (typeof opts.liquidityPoolId !== "string") {
    throw new Error("liquidityPoolId is invalid");
  }
  const ledgerKey = LedgerKey.liquidityPool(
    new LedgerKeyLiquidityPool({
      liquidityPoolId: new PoolId(hexToUint8Array(opts.liquidityPoolId))
    })
  );
  const op = RevokeSponsorshipOp.revokeSponsorshipLedgerEntry(ledgerKey);
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.revokeSponsorship(op)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}
function revokeSignerSponsorship(opts = {}) {
  if (!StrKey.isValidEd25519PublicKey(opts.account)) {
    throw new Error("account is invalid");
  }
  let key;
  if (opts.signer.ed25519PublicKey) {
    if (!StrKey.isValidEd25519PublicKey(opts.signer.ed25519PublicKey)) {
      throw new Error("signer.ed25519PublicKey is invalid.");
    }
    const rawKey = StrKey.decodeEd25519PublicKey(opts.signer.ed25519PublicKey);
    key = SignerKey$1.signerKeyTypeEd25519(rawKey);
  } else if (opts.signer.preAuthTx) {
    let buffer;
    if (typeof opts.signer.preAuthTx === "string") {
      buffer = hexToUint8Array(opts.signer.preAuthTx);
    } else {
      buffer = opts.signer.preAuthTx;
    }
    if (!(buffer instanceof Uint8Array && buffer.length === 32)) {
      throw new Error("signer.preAuthTx must be 32 bytes Uint8Array.");
    }
    key = SignerKey$1.signerKeyTypePreAuthTx(buffer);
  } else if (opts.signer.sha256Hash) {
    let buffer;
    if (typeof opts.signer.sha256Hash === "string") {
      buffer = hexToUint8Array(opts.signer.sha256Hash);
    } else {
      buffer = opts.signer.sha256Hash;
    }
    if (!(buffer instanceof Uint8Array && buffer.length === 32)) {
      throw new Error("signer.sha256Hash must be 32 bytes Uint8Array.");
    }
    key = SignerKey$1.signerKeyTypeHashX(buffer);
  } else if (opts.signer.ed25519SignedPayload) {
    if (!StrKey.isValidSignedPayload(opts.signer.ed25519SignedPayload)) {
      throw new Error("signer.ed25519SignedPayload is invalid.");
    }
    const rawPayload = StrKey.decodeSignedPayload(
      opts.signer.ed25519SignedPayload
    );
    const signedPayloadXdr = SignerKeyEd25519SignedPayload.fromXdr(rawPayload);
    key = SignerKey$1.signerKeyTypeEd25519SignedPayload(signedPayloadXdr);
  } else {
    throw new Error("signer is invalid");
  }
  const signer = new RevokeSponsorshipOpSigner({
    accountId: Keypair.fromPublicKey(opts.account).xdrAccountId(),
    signerKey: key
  });
  const op = RevokeSponsorshipOp.revokeSponsorshipSigner(signer);
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.revokeSponsorship(op)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/clawback.js
function clawback(opts) {
  if (!isValidAmount(opts.amount)) {
    throw new TypeError(constructAmountRequirementsError("amount"));
  }
  let from;
  try {
    from = decodeAddressToMuxedAccount(opts.from);
  } catch {
    throw new Error("from address is invalid");
  }
  const clawbackOp = new ClawbackOp({
    amount: toXdrAmount(opts.amount),
    asset: opts.asset.toXdrObject(),
    from
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.clawback(clawbackOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/set_trustline_flags.js
function setTrustLineFlags(opts) {
  if (typeof opts.flags !== "object" || Object.keys(opts.flags).length === 0) {
    throw new Error("opts.flags must be a map of boolean flags to modify");
  }
  const mapping = {
    authorized: TrustLineFlags.authorizedFlag,
    authorizedToMaintainLiabilities: TrustLineFlags.authorizedToMaintainLiabilitiesFlag,
    clawbackEnabled: TrustLineFlags.trustlineClawbackEnabledFlag
  };
  let clearFlag = 0;
  let setFlag = 0;
  Object.keys(opts.flags).forEach((flagName) => {
    if (!Object.prototype.hasOwnProperty.call(mapping, flagName)) {
      throw new Error(`unsupported flag name specified: ${flagName}`);
    }
    const flagValue = opts.flags[flagName];
    const bit = mapping[flagName];
    if (!bit) {
      throw new Error(`Invalid flag name: ${flagName}`);
    }
    if (typeof flagValue !== "boolean" && typeof flagValue !== "undefined") {
      throw new TypeError(
        `opts.flags.${flagName} must be a boolean (got ${typeof flagValue})`
      );
    }
    if (flagValue === true) {
      setFlag |= bit.value;
    } else if (flagValue === false) {
      clearFlag |= bit.value;
    }
  });
  const trustor = Keypair.fromPublicKey(opts.trustor).xdrAccountId();
  const asset = opts.asset.toXdrObject();
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.setTrustLineFlags(
      new SetTrustLineFlagsOp({
        trustor,
        asset,
        clearFlags: clearFlag,
        setFlags: setFlag
      })
    )
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/liquidity_pool_deposit.js
function liquidityPoolDeposit(opts = {}) {
  const { liquidityPoolId, maxAmountA, maxAmountB, minPrice, maxPrice } = opts;
  if (!liquidityPoolId) {
    throw new TypeError("liquidityPoolId argument is required");
  }
  const liquidityPoolIdXdr = new PoolId(hexToUint8Array(liquidityPoolId));
  if (!isValidAmount(maxAmountA, true)) {
    throw new TypeError(constructAmountRequirementsError("maxAmountA"));
  }
  const maxAmountAXdr = toXdrAmount(maxAmountA);
  if (!isValidAmount(maxAmountB, true)) {
    throw new TypeError(constructAmountRequirementsError("maxAmountB"));
  }
  const maxAmountBXdr = toXdrAmount(maxAmountB);
  if (minPrice === void 0) {
    throw new TypeError("minPrice argument is required");
  }
  const minPriceXdr = toXdrPrice(minPrice);
  if (maxPrice === void 0) {
    throw new TypeError("maxPrice argument is required");
  }
  const maxPriceXdr = toXdrPrice(maxPrice);
  const liquidityPoolDepositOp = new LiquidityPoolDepositOp({
    liquidityPoolId: liquidityPoolIdXdr,
    maxAmountA: maxAmountAXdr,
    maxAmountB: maxAmountBXdr,
    minPrice: minPriceXdr,
    maxPrice: maxPriceXdr
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.liquidityPoolDeposit(liquidityPoolDepositOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/liquidity_pool_withdraw.js
function liquidityPoolWithdraw(opts = {}) {
  if (!opts.liquidityPoolId) {
    throw new TypeError("liquidityPoolId argument is required");
  }
  const liquidityPoolId = new PoolId(hexToUint8Array(opts.liquidityPoolId));
  if (!isValidAmount(opts.amount)) {
    throw new TypeError(constructAmountRequirementsError("amount"));
  }
  const amount = toXdrAmount(opts.amount);
  if (!isValidAmount(opts.minAmountA, true)) {
    throw new TypeError(constructAmountRequirementsError("minAmountA"));
  }
  const minAmountA = toXdrAmount(opts.minAmountA);
  if (!isValidAmount(opts.minAmountB, true)) {
    throw new TypeError(constructAmountRequirementsError("minAmountB"));
  }
  const minAmountB = toXdrAmount(opts.minAmountB);
  const liquidityPoolWithdrawOp = new LiquidityPoolWithdrawOp({
    liquidityPoolId,
    amount,
    minAmountA,
    minAmountB
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.liquidityPoolWithdraw(liquidityPoolWithdrawOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/address.js
var Address = class _Address {
  _type;
  _key;
  /**
   * @param address - a {@link StrKey} of the address value
   */
  constructor(address) {
    if (StrKey.isValidEd25519PublicKey(address)) {
      this._type = "account";
      this._key = StrKey.decodeEd25519PublicKey(address);
    } else if (StrKey.isValidContract(address)) {
      this._type = "contract";
      this._key = StrKey.decodeContract(address);
    } else if (StrKey.isValidMed25519PublicKey(address)) {
      this._type = "muxedAccount";
      this._key = StrKey.decodeMed25519PublicKey(address);
    } else if (StrKey.isValidMuxedContract(address)) {
      this._type = "muxedContract";
      this._key = StrKey.decodeMuxedContract(address);
    } else if (StrKey.isValidClaimableBalance(address)) {
      this._type = "claimableBalance";
      this._key = StrKey.decodeClaimableBalance(address);
    } else if (StrKey.isValidLiquidityPool(address)) {
      this._type = "liquidityPool";
      this._key = StrKey.decodeLiquidityPool(address);
    } else {
      throw new Error(`Unsupported address type: ${address}`);
    }
  }
  /**
   * Parses a string and returns an Address object.
   *
   * @param address - The address to parse. ex. `GB3KJPLFUYN5VL6R3GU3EGCGVCKFDSD7BEDX42HWG5BWFKB3KQGJJRMA`
   */
  static fromString(address) {
    return new _Address(address);
  }
  /**
   * Creates a new account Address object from raw bytes.
   *
   * @param buffer - The bytes of an address to parse.
   */
  static account(buffer) {
    return new _Address(StrKey.encodeEd25519PublicKey(buffer));
  }
  /**
   * Creates a new contract Address object from raw bytes.
   *
   * @param buffer - The bytes of an address to parse.
   */
  static contract(buffer) {
    return new _Address(StrKey.encodeContract(buffer));
  }
  /**
   * Creates a new claimable balance Address object from raw bytes.
   *
   * @param buffer - The bytes of a claimable balance ID to parse.
   */
  static claimableBalance(buffer) {
    return new _Address(StrKey.encodeClaimableBalance(buffer));
  }
  /**
   * Creates a new liquidity pool Address object from raw bytes.
   *
   * @param buffer - The bytes of an LP ID to parse.
   */
  static liquidityPool(buffer) {
    return new _Address(StrKey.encodeLiquidityPool(buffer));
  }
  /**
   * Creates a new muxed account Address object from raw bytes.
   *
   * @param buffer - The bytes of an address to parse.
   */
  static muxedAccount(buffer) {
    return new _Address(StrKey.encodeMed25519PublicKey(buffer));
  }
  /**
   * Creates a new muxed contract Address object from raw bytes: the 32-byte
   * contract ID followed by the 8-byte big-endian mux ID.
   *
   * @param buffer - The bytes of an address to parse.
   */
  static muxedContract(buffer) {
    return new _Address(StrKey.encodeMuxedContract(buffer));
  }
  /**
   * Convert this from an xdr.ScVal type.
   *
   * @param scVal - The xdr.ScVal type to parse
   */
  static fromScVal(scVal) {
    if (scVal.type !== "scvAddress") {
      throw new Error(`Unsupported ScVal type: ${scVal.type}`);
    }
    return _Address.fromScAddress(scVal.address);
  }
  /**
   * Convert this from an xdr.ScAddress type
   *
   * @param scAddress - The xdr.ScAddress type to parse
   */
  static fromScAddress(scAddress) {
    switch (scAddress.type) {
      case "scAddressTypeAccount":
        return _Address.account(scAddress.accountId.ed25519.toBytes());
      case "scAddressTypeContract":
        return _Address.contract(scAddress.contractId.value);
      case "scAddressTypeMuxedAccount": {
        const muxed = scAddress.value;
        const raw = concatUint8Arrays([
          muxed.ed25519.toBytes(),
          MuxedEd25519Account.schema.encode(muxed.toXdrObject()).subarray(0, 8)
        ]);
        return _Address.muxedAccount(raw);
      }
      case "scAddressTypeClaimableBalance": {
        const cbi = scAddress.value;
        return _Address.claimableBalance(
          concatUint8Arrays([
            Uint8Array.of(
              ClaimableBalanceIdType.claimableBalanceIdTypeV0.value
            ),
            cbi.v0.value
          ])
        );
      }
      case "scAddressTypeLiquidityPool":
        return _Address.liquidityPool(scAddress.value.toBytes());
      case "scAddressTypeMuxedContract": {
        const muxed = scAddress.value;
        return _Address.muxedContract(
          packMuxedContract(muxed.contractId.value, muxed.id)
        );
      }
      default:
        throw new Error("Unsupported address type");
    }
  }
  /**
   * Serialize an address to string.
   */
  toString() {
    switch (this._type) {
      case "account":
        return StrKey.encodeEd25519PublicKey(this._key);
      case "contract":
        return StrKey.encodeContract(this._key);
      case "claimableBalance":
        return StrKey.encodeClaimableBalance(this._key);
      case "liquidityPool":
        return StrKey.encodeLiquidityPool(this._key);
      case "muxedAccount":
        return StrKey.encodeMed25519PublicKey(this._key);
      case "muxedContract":
        return StrKey.encodeMuxedContract(this._key);
      default:
        throw new Error("Unsupported address type");
    }
  }
  /**
   * Convert this Address to an xdr.ScVal type.
   */
  toScVal() {
    return ScVal.scvAddress(this.toScAddress());
  }
  /**
   * Convert this Address to an xdr.ScAddress type.
   */
  toScAddress() {
    switch (this._type) {
      case "account":
        return ScAddress.scAddressTypeAccount(
          PublicKey.publicKeyTypeEd25519(this._key)
        );
      case "contract":
        return ScAddress.scAddressTypeContract(new ContractId(this._key));
      case "liquidityPool":
        return ScAddress.scAddressTypeLiquidityPool(new PoolId(this._key));
      case "claimableBalance":
        return ScAddress.scAddressTypeClaimableBalance(
          new ClaimableBalanceIdV0(new Hash(this._key.subarray(1)))
        );
      case "muxedAccount":
        return ScAddress.scAddressTypeMuxedAccount(
          new MuxedEd25519Account({
            ed25519: this._key.subarray(0, 32),
            id: Uint64.fromXdr(this._key.subarray(32, 40), "raw")
          })
        );
      case "muxedContract": {
        const { contractId, id } = unpackMuxedContract(this._key);
        return ScAddress.scAddressTypeMuxedContract(
          new MuxedContract({ id, contractId: new ContractId(contractId) })
        );
      }
      default:
        throw new Error("Unsupported address type");
    }
  }
  /**
   * Return the raw public key bytes for this address.
   */
  toBuffer() {
    return this._key;
  }
  /**
   * Return the type of this address.
   */
  get type() {
    return this._type;
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/invoke_host_function.js
function invokeHostFunction(opts) {
  if (!opts.func) {
    throw new TypeError(
      `host function invocation ('func') required (got ${JSON.stringify(opts)})`
    );
  }
  if (opts.func.type === "hostFunctionTypeInvokeContract") {
    opts.func.value.args.forEach((arg) => {
      let scv;
      try {
        scv = Address.fromScVal(arg);
      } catch {
        return;
      }
      switch (scv.type) {
        case "claimableBalance":
        case "liquidityPool":
          throw new TypeError(
            `claimable balances and liquidity pools cannot be arguments to invokeHostFunction`
          );
      }
    });
  }
  const invokeHostFunctionOp = new InvokeHostFunctionOp({
    hostFunction: opts.func,
    auth: opts.auth || []
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.invokeHostFunction(invokeHostFunctionOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}
function invokeContractFunction(opts) {
  const c = new Address(opts.contract);
  if (c.type !== "contract") {
    throw new TypeError(
      `expected contract strkey instance, got ${c.toString()}`
    );
  }
  return invokeHostFunction({
    func: HostFunction.hostFunctionTypeInvokeContract(
      new InvokeContractArgs({
        contractAddress: c.toScAddress(),
        functionName: opts.function,
        args: opts.args
      })
    ),
    ...opts.source !== void 0 && { source: opts.source },
    ...opts.auth !== void 0 && { auth: opts.auth }
  });
}
function createCustomContract(opts) {
  const salt = Uint8Array.from(opts.salt || getSalty());
  let executable;
  if (opts.externalRef !== void 0) {
    if (opts.wasmHash !== void 0) {
      throw new TypeError(
        `Must provide only one of: 'opts.wasmHash' or 'opts.externalRef'`
      );
    }
    let ref = opts.externalRef;
    if (!(ref instanceof ContractExecutableExternalRef)) {
      const owner = ref.owner instanceof Address ? ref.owner : new Address(ref.owner);
      ref = new ContractExecutableExternalRef({
        executableOwner: owner.toScAddress(),
        tag: ref.tag
      });
    }
    if (ref.executableOwner.type !== "scAddressTypeContract") {
      throw new TypeError(
        `expected contract address in 'opts.externalRef.owner', got ` + Address.fromScAddress(ref.executableOwner).toString()
      );
    }
    executable = ContractExecutable.contractExecutableExternalRef(ref);
  } else {
    if (!opts.wasmHash || opts.wasmHash.length !== 32) {
      throw new TypeError(
        `expected hash(contract WASM) in 'opts.wasmHash', got ${String(opts.wasmHash)}`
      );
    }
    executable = ContractExecutable.contractExecutableWasm(
      new Hash(Uint8Array.from(opts.wasmHash))
    );
  }
  if (salt.length !== 32) {
    throw new TypeError(
      `expected 32-byte salt in 'opts.salt', got ${String(opts.salt)}`
    );
  }
  return invokeHostFunction({
    func: HostFunction.hostFunctionTypeCreateContractV2(
      new CreateContractArgsV2({
        executable,
        contractIdPreimage: ContractIdPreimage.contractIdPreimageFromAddress(
          new ContractIdPreimageFromAddress({
            address: opts.address.toScAddress(),
            salt
          })
        ),
        constructorArgs: opts.constructorArgs ?? []
      })
    ),
    ...opts.source !== void 0 && { source: opts.source },
    ...opts.auth !== void 0 && { auth: opts.auth }
  });
}
function createStellarAssetContract(opts) {
  let asset = opts.asset;
  if (typeof asset === "string") {
    const parts = asset.split(":");
    const code = parts[0];
    if (code === void 0) {
      throw new TypeError(
        `expected Asset in 'opts.asset', got ${String(opts.asset)}`
      );
    }
    asset = new Asset(code, parts[1]);
  }
  if (!(asset instanceof Asset)) {
    throw new TypeError(
      `expected Asset in 'opts.asset', got ${String(opts.asset)}`
    );
  }
  return invokeHostFunction({
    func: HostFunction.hostFunctionTypeCreateContract(
      new CreateContractArgs({
        executable: ContractExecutable.contractExecutableStellarAsset(),
        contractIdPreimage: ContractIdPreimage.contractIdPreimageFromAsset(
          asset.toXdrObject()
        )
      })
    ),
    auth: opts.auth || [],
    ...opts.source !== void 0 && { source: opts.source }
  });
}
function uploadContractWasm(opts) {
  return invokeHostFunction({
    func: HostFunction.hostFunctionTypeUploadContractWasm(
      Uint8Array.from(opts.wasm)
      // coalesce subclasses to a plain Uint8Array copy
    ),
    auth: opts.auth || [],
    ...opts.source !== void 0 && { source: opts.source }
  });
}
function getSalty() {
  return Keypair.random().xdrPublicKey().value.toBytes();
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/extend_footprint_ttl.js
function extendFootprintTtl(opts) {
  if ((opts.extendTo ?? -1) <= 0) {
    throw new RangeError("extendTo has to be positive");
  }
  const extendFootprintOp = new ExtendFootprintTtlOp({
    ext: ExtensionPoint.v0(),
    extendTo: opts.extendTo
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.extendFootprintTtl(extendFootprintOp)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operations/restore_footprint.js
function restoreFootprint(opts = {}) {
  const op = new RestoreFootprintOp({
    ext: ExtensionPoint.v0()
  });
  const opAttributes = {
    sourceAccount: null,
    body: OperationBody.restoreFootprint(op)
  };
  setSourceAccount(opAttributes, opts);
  return new Operation(opAttributes);
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/operation.js
var AuthRequiredFlag = 1 << 0;
var AuthRevocableFlag = 1 << 1;
var AuthImmutableFlag = 1 << 2;
var AuthClawbackEnabledFlag = 1 << 3;
var Operation2 = class _Operation {
  /**
   * @deprecated Use {@link Operation.fromXdrObject} instead.
   * Deprecated in version v17.0.0
   */
  static fromXDRObject(operation) {
    return _Operation.fromXdrObject(operation);
  }
  /**
   * Deconstructs the raw XDR operation object into the structured object that
   * was used to create the operation (i.e. the `opts` parameter to most ops).
   *
   * @param operation - An XDR Operation.
   */
  static fromXdrObject(operation) {
    const result = {};
    const sourceAccount = operation.sourceAccount;
    if (sourceAccount) {
      result.source = encodeMuxedAccountToAddress(sourceAccount);
    }
    const attrs = "value" in operation.body ? operation.body.value : void 0;
    const operationName = operation.body.type;
    switch (operationName) {
      case "createAccount": {
        result.type = "createAccount";
        result.destination = accountIdtoAddress(attrs.destination);
        result.startingBalance = fromXdrAmount(attrs.startingBalance);
        break;
      }
      case "payment": {
        result.type = "payment";
        result.destination = encodeMuxedAccountToAddress(attrs.destination);
        result.asset = Asset.fromOperation(attrs.asset);
        result.amount = fromXdrAmount(attrs.amount);
        break;
      }
      case "pathPaymentStrictReceive": {
        result.type = "pathPaymentStrictReceive";
        result.sendAsset = Asset.fromOperation(attrs.sendAsset);
        result.sendMax = fromXdrAmount(attrs.sendMax);
        result.destination = encodeMuxedAccountToAddress(attrs.destination);
        result.destAsset = Asset.fromOperation(attrs.destAsset);
        result.destAmount = fromXdrAmount(attrs.destAmount);
        result.path = attrs.path.map(
          (a) => Asset.fromOperation(a)
        );
        break;
      }
      case "pathPaymentStrictSend": {
        result.type = "pathPaymentStrictSend";
        result.sendAsset = Asset.fromOperation(attrs.sendAsset);
        result.sendAmount = fromXdrAmount(attrs.sendAmount);
        result.destination = encodeMuxedAccountToAddress(attrs.destination);
        result.destAsset = Asset.fromOperation(attrs.destAsset);
        result.destMin = fromXdrAmount(attrs.destMin);
        result.path = attrs.path.map(
          (a) => Asset.fromOperation(a)
        );
        break;
      }
      case "changeTrust": {
        result.type = "changeTrust";
        switch (attrs.line.type) {
          case "assetTypePoolShare":
            result.line = LiquidityPoolAsset.fromOperation(attrs.line);
            break;
          default:
            result.line = Asset.fromOperation(attrs.line);
            break;
        }
        result.limit = fromXdrAmount(attrs.limit);
        break;
      }
      case "allowTrust": {
        result.type = "allowTrust";
        result.trustor = accountIdtoAddress(attrs.trustor);
        result.assetCode = trimEnd(
          uint8ArrayToString(attrs.asset.value.value),
          "\0"
        );
        result.authorize = attrs.authorize;
        break;
      }
      case "setOptions": {
        result.type = "setOptions";
        if (attrs.inflationDest) {
          result.inflationDest = accountIdtoAddress(attrs.inflationDest);
        }
        result.clearFlags = attrs.clearFlags ?? void 0;
        result.setFlags = attrs.setFlags ?? void 0;
        result.masterWeight = attrs.masterWeight ?? void 0;
        result.lowThreshold = attrs.lowThreshold ?? void 0;
        result.medThreshold = attrs.medThreshold ?? void 0;
        result.highThreshold = attrs.highThreshold ?? void 0;
        result.homeDomain = attrs.homeDomain === null ? void 0 : attrs.homeDomain.toString();
        if (attrs.signer) {
          const signer = {};
          const key = attrs.signer.key;
          switch (key.type) {
            case "signerKeyTypeEd25519":
              signer.ed25519PublicKey = StrKey.encodeEd25519PublicKey(
                key.ed25519.toBytes()
              );
              break;
            case "signerKeyTypePreAuthTx":
              signer.preAuthTx = key.preAuthTx.toBytes().slice();
              break;
            case "signerKeyTypeHashX":
              signer.sha256Hash = key.hashX.toBytes().slice();
              break;
            case "signerKeyTypeEd25519SignedPayload":
              signer.ed25519SignedPayload = StrKey.encodeSignedPayload(
                key.ed25519SignedPayload.toXdr()
              );
              break;
          }
          signer.weight = attrs.signer.weight;
          result.signer = signer;
        }
        break;
      }
      // the next case intentionally falls through!
      case "manageOffer":
      case "manageSellOffer": {
        result.type = "manageSellOffer";
        result.selling = Asset.fromOperation(attrs.selling);
        result.buying = Asset.fromOperation(attrs.buying);
        result.amount = fromXdrAmount(attrs.amount);
        result.price = fromXdrPrice(attrs.price);
        result.offerId = attrs.offerId.toString();
        break;
      }
      case "manageBuyOffer": {
        result.type = "manageBuyOffer";
        result.selling = Asset.fromOperation(attrs.selling);
        result.buying = Asset.fromOperation(attrs.buying);
        result.buyAmount = fromXdrAmount(attrs.buyAmount);
        result.price = fromXdrPrice(attrs.price);
        result.offerId = attrs.offerId.toString();
        break;
      }
      // the next case intentionally falls through!
      case "createPassiveOffer":
      case "createPassiveSellOffer": {
        result.type = "createPassiveSellOffer";
        result.selling = Asset.fromOperation(attrs.selling);
        result.buying = Asset.fromOperation(attrs.buying);
        result.amount = fromXdrAmount(attrs.amount);
        result.price = fromXdrPrice(attrs.price);
        break;
      }
      case "accountMerge": {
        result.type = "accountMerge";
        result.destination = encodeMuxedAccountToAddress(attrs);
        break;
      }
      case "manageData": {
        result.type = "manageData";
        result.name = attrs.dataName.toString();
        result.value = attrs.dataValue === null ? void 0 : attrs.dataValue.value.slice();
        break;
      }
      case "inflation": {
        result.type = "inflation";
        break;
      }
      case "bumpSequence": {
        result.type = "bumpSequence";
        result.bumpTo = attrs.bumpTo.toString();
        break;
      }
      case "createClaimableBalance": {
        result.type = "createClaimableBalance";
        result.asset = Asset.fromOperation(attrs.asset);
        result.amount = fromXdrAmount(attrs.amount);
        result.claimants = [];
        attrs.claimants.forEach((claimant) => {
          result.claimants.push(Claimant.fromXdr(claimant));
        });
        break;
      }
      case "claimClaimableBalance": {
        result.type = "claimClaimableBalance";
        result.balanceId = attrs.toXdr("hex");
        break;
      }
      case "beginSponsoringFutureReserves": {
        result.type = "beginSponsoringFutureReserves";
        result.sponsoredId = accountIdtoAddress(attrs.sponsoredId);
        break;
      }
      case "endSponsoringFutureReserves": {
        result.type = "endSponsoringFutureReserves";
        break;
      }
      case "revokeSponsorship": {
        extractRevokeSponshipDetails(attrs, result);
        break;
      }
      case "clawback": {
        result.type = "clawback";
        result.amount = fromXdrAmount(attrs.amount);
        result.from = encodeMuxedAccountToAddress(attrs.from);
        result.asset = Asset.fromOperation(attrs.asset);
        break;
      }
      case "clawbackClaimableBalance": {
        result.type = "clawbackClaimableBalance";
        result.balanceId = attrs.toXdr("hex");
        break;
      }
      case "setTrustLineFlags": {
        result.type = "setTrustLineFlags";
        result.asset = Asset.fromOperation(attrs.asset);
        result.trustor = accountIdtoAddress(attrs.trustor);
        const clears = attrs.clearFlags;
        const sets = attrs.setFlags;
        const mapping = {
          authorized: TrustLineFlags.authorizedFlag,
          authorizedToMaintainLiabilities: TrustLineFlags.authorizedToMaintainLiabilitiesFlag,
          clawbackEnabled: TrustLineFlags.trustlineClawbackEnabledFlag
        };
        const getFlagValue = (key) => {
          const bit = mapping[key]?.value ?? 0;
          if (sets & bit) {
            return true;
          }
          if (clears & bit) {
            return false;
          }
          return void 0;
        };
        const flags = {};
        Object.keys(mapping).forEach((flagName) => {
          flags[flagName] = getFlagValue(flagName);
        });
        result.flags = flags;
        break;
      }
      case "liquidityPoolDeposit": {
        result.type = "liquidityPoolDeposit";
        result.liquidityPoolId = uint8ArrayToHex(attrs.liquidityPoolId.value);
        result.maxAmountA = fromXdrAmount(attrs.maxAmountA);
        result.maxAmountB = fromXdrAmount(attrs.maxAmountB);
        result.minPrice = fromXdrPrice(attrs.minPrice);
        result.maxPrice = fromXdrPrice(attrs.maxPrice);
        break;
      }
      case "liquidityPoolWithdraw": {
        result.type = "liquidityPoolWithdraw";
        result.liquidityPoolId = uint8ArrayToHex(attrs.liquidityPoolId.value);
        result.amount = fromXdrAmount(attrs.amount);
        result.minAmountA = fromXdrAmount(attrs.minAmountA);
        result.minAmountB = fromXdrAmount(attrs.minAmountB);
        break;
      }
      case "invokeHostFunction": {
        result.type = "invokeHostFunction";
        result.func = attrs.hostFunction;
        result.auth = attrs.auth ?? [];
        break;
      }
      case "extendFootprintTtl": {
        result.type = "extendFootprintTtl";
        result.extendTo = attrs.extendTo;
        break;
      }
      case "restoreFootprint": {
        result.type = "restoreFootprint";
        break;
      }
      default: {
        throw new Error(`Unknown operation: ${operationName}`);
      }
    }
    return result;
  }
  // Attach all imported operations as static methods on the Operation class
  static accountMerge = accountMerge;
  static allowTrust = allowTrust;
  static bumpSequence = bumpSequence;
  static changeTrust = changeTrust;
  static createAccount = createAccount;
  static createClaimableBalance = createClaimableBalance;
  static claimClaimableBalance = claimClaimableBalance;
  static clawbackClaimableBalance = clawbackClaimableBalance;
  static createPassiveSellOffer = createPassiveSellOffer;
  static inflation = inflation;
  static manageData = manageData;
  static manageSellOffer = manageSellOffer;
  static manageBuyOffer = manageBuyOffer;
  static pathPaymentStrictReceive = pathPaymentStrictReceive;
  static pathPaymentStrictSend = pathPaymentStrictSend;
  static payment = payment;
  static setOptions = setOptions;
  static beginSponsoringFutureReserves = beginSponsoringFutureReserves;
  static endSponsoringFutureReserves = endSponsoringFutureReserves;
  static revokeAccountSponsorship = revokeAccountSponsorship;
  static revokeTrustlineSponsorship = revokeTrustlineSponsorship;
  static revokeOfferSponsorship = revokeOfferSponsorship;
  static revokeDataSponsorship = revokeDataSponsorship;
  static revokeClaimableBalanceSponsorship = revokeClaimableBalanceSponsorship;
  static revokeLiquidityPoolSponsorship = revokeLiquidityPoolSponsorship;
  static revokeSignerSponsorship = revokeSignerSponsorship;
  static clawback = clawback;
  static setTrustLineFlags = setTrustLineFlags;
  static liquidityPoolDeposit = liquidityPoolDeposit;
  static liquidityPoolWithdraw = liquidityPoolWithdraw;
  static invokeHostFunction = invokeHostFunction;
  static extendFootprintTtl = extendFootprintTtl;
  static restoreFootprint = restoreFootprint;
  // These are not `xdr.Operation`s directly, but proxies for common
  // versions of `Operation.invokeHostFunction`
  static createStellarAssetContract = createStellarAssetContract;
  static invokeContractFunction = invokeContractFunction;
  static createCustomContract = createCustomContract;
  static uploadContractWasm = uploadContractWasm;
};
function extractRevokeSponshipDetails(attrs, result) {
  switch (attrs.type) {
    case "revokeSponsorshipLedgerEntry": {
      const ledgerKey = attrs.ledgerKey;
      switch (ledgerKey.type) {
        case "account": {
          result.type = "revokeAccountSponsorship";
          result.account = accountIdtoAddress(ledgerKey.account.accountId);
          break;
        }
        case "trustline": {
          result.type = "revokeTrustlineSponsorship";
          result.account = accountIdtoAddress(ledgerKey.trustLine.accountId);
          const xdrAsset = ledgerKey.trustLine.asset;
          switch (xdrAsset.type) {
            case "assetTypePoolShare":
              result.asset = LiquidityPoolId.fromOperation(xdrAsset);
              break;
            default:
              result.asset = Asset.fromOperation(xdrAsset);
              break;
          }
          break;
        }
        case "offer": {
          result.type = "revokeOfferSponsorship";
          result.seller = accountIdtoAddress(ledgerKey.offer.sellerId);
          result.offerId = ledgerKey.offer.offerId.toString();
          break;
        }
        case "data": {
          result.type = "revokeDataSponsorship";
          result.account = accountIdtoAddress(ledgerKey.data.accountId);
          result.name = ledgerKey.data.dataName.toString();
          break;
        }
        case "claimableBalance": {
          result.type = "revokeClaimableBalanceSponsorship";
          result.balanceId = ledgerKey.claimableBalance.balanceId.toXdr("hex");
          break;
        }
        case "liquidityPool": {
          result.type = "revokeLiquidityPoolSponsorship";
          result.liquidityPoolId = uint8ArrayToHex(
            ledgerKey.liquidityPool.liquidityPoolId.value
          );
          break;
        }
        default: {
          throw new Error(`Unknown ledgerKey: ${ledgerKey.type}`);
        }
      }
      break;
    }
    case "revokeSponsorshipSigner": {
      const signer = attrs.signer;
      result.type = "revokeSignerSponsorship";
      result.account = accountIdtoAddress(signer.accountId);
      result.signer = convertXdrSignerKeyToObject(signer.signerKey);
      break;
    }
    default: {
      throw new Error(`Unknown revokeSponsorship: ${attrs.type}`);
    }
  }
}
function convertXdrSignerKeyToObject(signerKey) {
  const attrs = {};
  switch (signerKey.type) {
    case "signerKeyTypeEd25519": {
      attrs.ed25519PublicKey = StrKey.encodeEd25519PublicKey(
        signerKey.value.toBytes()
      );
      break;
    }
    case "signerKeyTypePreAuthTx": {
      attrs.preAuthTx = uint8ArrayToHex(signerKey.value.toBytes());
      break;
    }
    case "signerKeyTypeHashX": {
      attrs.sha256Hash = uint8ArrayToHex(signerKey.value.toBytes());
      break;
    }
    case "signerKeyTypeEd25519SignedPayload": {
      const signedPayload = signerKey.value;
      attrs.ed25519SignedPayload = StrKey.encodeSignedPayload(
        signedPayload.toXdr()
      );
      break;
    }
    default: {
      throw new Error("Unknown signerKey type: " + signerKey.type);
    }
  }
  return attrs;
}
function accountIdtoAddress(accountId) {
  return StrKey.encodeEd25519PublicKey(accountId.value.toBytes());
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/memo.js
var MemoNone2 = "none";
var MemoID = "id";
var MemoText2 = "text";
var MemoHash2 = "hash";
var MemoReturn2 = "return";
var Memo = class _Memo {
  _type;
  _value;
  /**
   * @param type - `MemoNone`, `MemoID`, `MemoText`, `MemoHash` or `MemoReturn`
   * @param value - `string` for `MemoID`, `MemoText`, `Uint8Array` or hex string for `MemoHash` or `MemoReturn`
   */
  constructor(type, value = null) {
    this._type = type;
    this._value = value;
    switch (this._type) {
      case MemoNone2:
        break;
      case MemoID:
        _Memo._validateIdValue(value);
        break;
      case MemoText2:
        _Memo._validateTextValue(value);
        break;
      case MemoHash2:
      case MemoReturn2:
        _Memo._validateHashValue(value);
        if (typeof value === "string") {
          this._value = hexToUint8Array(value);
        }
        break;
      default:
        throw new Error("Invalid memo type");
    }
  }
  /**
   * Contains memo type: `MemoNone`, `MemoID`, `MemoText`, `MemoHash` or `MemoReturn`
   */
  get type() {
    return this._type;
  }
  set type(_type) {
    throw new Error("Memo is immutable");
  }
  /**
   * Contains memo value:
   * * `null` for `MemoNone`,
   * * `string` for `MemoID`,
   * * `Uint8Array` for `MemoText` after decoding using `fromXdrObject`, original value otherwise,
   * * `Uint8Array` for `MemoHash`, `MemoReturn`.
   */
  get value() {
    switch (this._type) {
      case MemoNone2:
        return null;
      case MemoID:
      case MemoText2:
        return this._value;
      case MemoHash2:
      case MemoReturn2:
        return Uint8Array.from(this._value);
      default:
        throw new Error("Invalid memo type");
    }
  }
  set value(_value) {
    throw new Error("Memo is immutable");
  }
  static _validateIdValue(value) {
    const error = new Error(`Expects a uint64 as a string. Got ${value}`);
    if (typeof value !== "string") {
      throw error;
    }
    if (!/^[0-9]+$/.test(value)) {
      throw error;
    }
    let number;
    try {
      number = new BigNumber2(value);
    } catch {
      throw error;
    }
    if (!number.isFinite()) {
      throw error;
    }
    if (number.isNaN()) {
      throw error;
    }
    if (number.isNegative()) {
      throw error;
    }
    if (!number.isInteger()) {
      throw error;
    }
    if (number.isGreaterThan("18446744073709551615")) {
      throw error;
    }
  }
  static _validateTextValue(value) {
    if (typeof value === "string") {
      if (stringToUint8Array(value).length > 28) {
        throw new Error("Expects string or Uint8Array, max 28 bytes");
      }
    } else if (value instanceof Uint8Array) {
      if (value.length > 28) {
        throw new Error("Expects string or Uint8Array, max 28 bytes");
      }
    } else {
      throw new Error("Expects string or Uint8Array, max 28 bytes");
    }
  }
  static _validateHashValue(value) {
    const error = new Error(
      `Expects a 32 byte hash value or hex encoded string. Got ${String(value)}`
    );
    if (value === null || typeof value === "undefined") {
      throw error;
    }
    let valueBytes;
    if (typeof value === "string") {
      if (!/^[0-9A-Fa-f]{64}$/g.test(value)) {
        throw error;
      }
      valueBytes = hexToUint8Array(value);
    } else if (value instanceof Uint8Array) {
      valueBytes = value;
    } else {
      throw error;
    }
    if (!valueBytes.length || valueBytes.length !== 32) {
      throw error;
    }
  }
  /**
   * Returns an empty memo (`MemoNone`).
   */
  static none() {
    return new _Memo(MemoNone2);
  }
  /**
   * Creates and returns a `MemoText` memo.
   *
   * @param text - memo text. A JS string is UTF-8 encoded on the wire, and
   *   a lone surrogate becomes U+FFFD with no error; pass a `Uint8Array`
   *   for byte-exact content. A plain `number[]` is not
   *   accepted (16.2.0 and earlier took one); wrap it: `new Uint8Array(arr)`.
   */
  static text(text) {
    return new _Memo(MemoText2, text);
  }
  /**
   * Creates and returns a `MemoID` memo.
   *
   * @param id - 64-bit number represented as a string
   */
  static id(id) {
    return new _Memo(MemoID, id);
  }
  /**
   * Creates and returns a `MemoHash` memo.
   *
   * @param hash - 32 byte hash or hex encoded string
   */
  static hash(hash2) {
    return new _Memo(MemoHash2, hash2);
  }
  /**
   * Creates and returns a `MemoReturn` memo.
   *
   * @param hash - 32 byte hash or hex encoded string
   */
  static return(hash2) {
    return new _Memo(MemoReturn2, hash2);
  }
  /**
   * Returns XDR memo object.
   */
  toXdrObject() {
    switch (this._type) {
      case MemoNone2:
        return Memo$1.memoNone();
      case MemoID:
        return Memo$1.memoId(Uint64.fromString(this._value));
      case MemoText2:
        return Memo$1.memoText(this._value);
      case MemoHash2:
        return Memo$1.memoHash(new Hash(this._value));
      case MemoReturn2:
        return Memo$1.memoReturn(new Hash(this._value));
      default:
        throw new Error("Invalid memo type");
    }
  }
  /**
   * Returns {@link Memo} from XDR memo object.
   *
   * @param object - XDR memo object
   */
  static fromXdrObject(object) {
    switch (object.type) {
      case "memoId":
        return _Memo.id(object.value.toString());
      case "memoText":
        return _Memo.text(Uint8Array.from(object.text.bytes));
      case "memoHash":
        return _Memo.hash(object.value.toBytes());
      case "memoReturn":
        return _Memo.return(object.value.toBytes());
      case "memoNone":
        return _Memo.none();
    }
    throw new Error("Unknown type");
  }
  /**
   * @deprecated Use {@link toXdrObject} instead.
   * Deprecated in version v17.0.0
   */
  toXDRObject() {
    return this.toXdrObject();
  }
  /**
   * @deprecated Use {@link Memo.fromXdrObject} instead.
   * Deprecated in version v17.0.0
   */
  static fromXDRObject(object) {
    return _Memo.fromXdrObject(object);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/transaction.js
var Transaction2 = class extends TransactionBase {
  _envelopeType;
  _source = "";
  _memo;
  _sequence;
  _operations;
  _timeBounds;
  _ledgerBounds;
  _minAccountSequence;
  _minAccountSequenceAge;
  _minAccountSequenceLedgerGap;
  _extraSigners;
  /**
   * @param envelope - transaction envelope object or base64 encoded string
   * @param networkPassphrase - passphrase of the target stellar network
   *     (e.g. "Public Global Stellar Network ; September 2015")
   */
  constructor(envelope, networkPassphrase) {
    const own = ownEnvelope(
      envelope,
      (value) => isUnionVariant(value, "envelopeTypeTxV0") || isUnionVariant(value, "envelopeTypeTx"),
      "envelopeTypeTxV0 or envelopeTypeTx"
    );
    const envelopeType = own.type;
    const txEnvelope = own.value;
    const tx = txEnvelope.tx;
    const fee = tx.fee.toString();
    const signatures = (txEnvelope.signatures || []).slice();
    super(tx, signatures, fee, networkPassphrase);
    this._envelopeType = envelopeType;
    this._memo = tx.memo;
    this._sequence = tx.seqNum.toString();
    switch (this._envelopeType) {
      case "envelopeTypeTxV0":
        this._source = StrKey.encodeEd25519PublicKey(
          tx.sourceAccountEd25519.toBytes()
        );
        break;
      default:
        this._source = encodeMuxedAccountToAddress(
          tx.sourceAccount
        );
        break;
    }
    let condV2 = null;
    let timeBounds = null;
    switch (this._envelopeType) {
      case "envelopeTypeTxV0":
        timeBounds = tx.timeBounds;
        break;
      case "envelopeTypeTx": {
        const cond = tx.cond;
        switch (cond.type) {
          case "precondTime":
            timeBounds = cond.value;
            break;
          case "precondV2":
            condV2 = cond.value;
            timeBounds = condV2.timeBounds;
            break;
        }
        break;
      }
    }
    if (timeBounds) {
      this._timeBounds = {
        minTime: timeBounds.minTime.toString(),
        maxTime: timeBounds.maxTime.toString()
      };
    }
    if (condV2) {
      const ledgerBounds = condV2.ledgerBounds;
      if (ledgerBounds) {
        this._ledgerBounds = {
          minLedger: ledgerBounds.minLedger,
          maxLedger: ledgerBounds.maxLedger
        };
      }
      const minSeq = condV2.minSeqNum;
      if (minSeq) {
        this._minAccountSequence = minSeq.toString();
      }
      this._minAccountSequenceAge = condV2.minSeqAge;
      this._minAccountSequenceLedgerGap = condV2.minSeqLedgerGap;
      this._extraSigners = condV2.extraSigners;
    }
    const operations = tx.operations || [];
    this._operations = operations.map(
      (op) => Operation2.fromXdrObject(op)
    );
  }
  /**
   * The time bounds for this transaction, with `minTime` and `maxTime` as
   * 64-bit unix timestamps (strings).
   */
  get timeBounds() {
    return this._timeBounds;
  }
  set timeBounds(_value) {
    throw new Error("Transaction is immutable");
  }
  /**
   * The ledger bounds for this transaction, with `minLedger` (uint32) and
   * `maxLedger` (uint32, or 0 for no upper bound).
   */
  get ledgerBounds() {
    return this._ledgerBounds;
  }
  set ledgerBounds(_value) {
    throw new Error("Transaction is immutable");
  }
  /** The minimum account sequence (64-bit, as a string). */
  get minAccountSequence() {
    return this._minAccountSequence;
  }
  set minAccountSequence(_value) {
    throw new Error("Transaction is immutable");
  }
  /** The minimum account sequence age (64-bit number of seconds). */
  get minAccountSequenceAge() {
    return this._minAccountSequenceAge;
  }
  set minAccountSequenceAge(_value) {
    throw new Error("Transaction is immutable");
  }
  /** The minimum account sequence ledger gap (32-bit number of ledgers). */
  get minAccountSequenceLedgerGap() {
    return this._minAccountSequenceLedgerGap;
  }
  set minAccountSequenceLedgerGap(_value) {
    throw new Error("Transaction is immutable");
  }
  /**
   * Array of extra signers as XDR objects; use {@link SignerKey.encodeSignerKey}
   * to convert to StrKey strings.
   */
  get extraSigners() {
    return this._extraSigners;
  }
  set extraSigners(_value) {
    throw new Error("Transaction is immutable");
  }
  /** The sequence number for this transaction. */
  get sequence() {
    return this._sequence;
  }
  set sequence(_value) {
    throw new Error("Transaction is immutable");
  }
  /** The source account for this transaction. */
  get source() {
    return this._source;
  }
  set source(_value) {
    throw new Error("Transaction is immutable");
  }
  /** The list of operations in this transaction. */
  get operations() {
    return this._operations;
  }
  set operations(_value) {
    throw new Error("Transaction is immutable");
  }
  /** The memo attached to this transaction. */
  get memo() {
    return Memo.fromXdrObject(this._memo);
  }
  set memo(_value) {
    throw new Error("Transaction is immutable");
  }
  /**
   * Returns the "signature base" of this transaction, which is the value
   * that, when hashed, should be signed to create a signature that
   * validators on the Stellar Network will accept.
   *
   * It is composed of a 4 prefix bytes followed by the xdr-encoded form
   * of this transaction.
   */
  signatureBase() {
    let tx = this.tx;
    if (this._envelopeType === "envelopeTypeTxV0") {
      tx = Transaction$1.fromXdr(
        concatUint8Arrays([
          // TransactionV0 is a transaction with the AccountID discriminant
          // stripped off, we need to put it back to build a valid transaction
          // which we can use to build a TransactionSignaturePayloadTaggedTransaction
          new Uint8Array(4),
          // AccountID discriminant: publicKeyTypeEd25519 = 0
          tx.toXdr()
        ])
      );
    }
    const taggedTransaction = TransactionSignaturePayloadTaggedTransaction.envelopeTypeTx(
      tx
    );
    const txSignature = new TransactionSignaturePayload({
      networkId: Hash.fromXdr(hash(this.networkPassphrase)),
      taggedTransaction
    });
    return txSignature.toXdr();
  }
  /**
   * To envelope returns a xdr.TransactionEnvelope which can be submitted to the network.
   */
  toEnvelope() {
    const rawTx = this.tx.toXdr();
    const signatures = this.signatures.slice();
    let envelope;
    switch (this._envelopeType) {
      case "envelopeTypeTxV0":
        envelope = TransactionEnvelope.envelopeTypeTxV0(
          new TransactionV0Envelope({
            tx: TransactionV0.fromXdr(rawTx),
            // make a copy of tx
            signatures
          })
        );
        break;
      case "envelopeTypeTx":
        envelope = TransactionEnvelope.envelopeTypeTx(
          new TransactionV1Envelope({
            tx: Transaction$1.fromXdr(rawTx),
            // make a copy of tx
            signatures
          })
        );
        break;
      default:
        throw new Error(
          `Invalid TransactionEnvelope: expected an envelopeTypeTxV0 or envelopeTypeTx but received an ${this._envelopeType}.`
        );
    }
    return envelope;
  }
  /**
   * Calculate the claimable balance ID for an operation within the transaction.
   *
   * @param opIndex - the index of the CreateClaimableBalance op
   *
   * @throws for invalid `opIndex` value, if op at `opIndex` is not
   *    `CreateClaimableBalance`, or for general XDR un/marshalling failures
   *
   * @see https://github.com/stellar/go/blob/d712346e61e288d450b0c08038c158f8848cc3e4/txnbuild/transaction.go#L392-L435
   *
   */
  getClaimableBalanceId(opIndex) {
    if (!Number.isInteger(opIndex) || opIndex < 0 || opIndex >= this.operations.length) {
      throw new RangeError("invalid operation index");
    }
    const op = this.operations[opIndex];
    if (op === void 0) {
      throw new RangeError("invalid operation index");
    }
    try {
      Operation2.createClaimableBalance(
        op
      );
    } catch (err) {
      throw new TypeError(
        `expected createClaimableBalance, got ${op.type}: ${String(err)}`
      );
    }
    const account = StrKey.decodeEd25519PublicKey(
      extractBaseAddress(this.source)
    );
    const operationId = HashIdPreimage.envelopeTypeOpId(
      new HashIdPreimageOperationId({
        sourceAccount: PublicKey.publicKeyTypeEd25519(account),
        seqNum: Int64.fromString(this.sequence),
        opNum: opIndex
      })
    );
    const opIdHash = hash(operationId.toXdr("raw"));
    const balanceId = ClaimableBalanceId.claimableBalanceIdTypeV0(
      new Hash(opIdHash)
    );
    return balanceId.toXdr("hex");
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/fee_bump_transaction.js
var FeeBumpTransaction2 = class extends TransactionBase {
  _feeSource;
  _innerTransaction;
  /**
   * @param envelope - transaction envelope object or base64 encoded string.
   * @param networkPassphrase - passphrase of the target Stellar network
   *     (e.g. "Public Global Stellar Network ; September 2015").
   */
  constructor(envelope, networkPassphrase) {
    const own = ownEnvelope(
      envelope,
      (value) => isUnionVariant(value, "envelopeTypeTxFeeBump"),
      "envelopeTypeTxFeeBump"
    );
    const txEnvelope = own.value;
    const tx = txEnvelope.tx;
    const fee = tx.fee.toString();
    const signatures = (txEnvelope.signatures || []).slice();
    super(tx, signatures, fee, networkPassphrase);
    const innerTxEnvelope = TransactionEnvelope.envelopeTypeTx(
      tx.innerTx.value
    );
    this._feeSource = encodeMuxedAccountToAddress(this.tx.feeSource);
    this._innerTransaction = new Transaction2(
      markSdkOwned(innerTxEnvelope),
      networkPassphrase
    );
  }
  /**
   * The inner transaction that this fee bump wraps.
   */
  get innerTransaction() {
    return this._innerTransaction;
  }
  /**
   * The operations from the inner transaction.
   */
  get operations() {
    return this._innerTransaction.operations;
  }
  /**
   * The account paying the fee for this transaction.
   */
  get feeSource() {
    return this._feeSource;
  }
  /**
   * Returns the "signature base" of this transaction, which is the value
   * that, when hashed, should be signed to create a signature that
   * validators on the Stellar Network will accept.
   *
   * It is composed of a 4 prefix bytes followed by the xdr-encoded form
   * of this transaction.
   */
  signatureBase() {
    const taggedTransaction = TransactionSignaturePayloadTaggedTransaction.envelopeTypeTxFeeBump(
      this.tx
    );
    const txSignature = new TransactionSignaturePayload({
      networkId: Hash.fromXdr(hash(this.networkPassphrase)),
      taggedTransaction
    });
    return txSignature.toXdr();
  }
  /**
   * To envelope returns a xdr.TransactionEnvelope which can be submitted to the network.
   */
  toEnvelope() {
    const envelope = new FeeBumpTransactionEnvelope({
      tx: FeeBumpTransaction$1.fromXdr(this.tx.toXdr()),
      // make a copy of the tx
      signatures: this.signatures.slice()
      // make a copy of the signatures
    });
    return TransactionEnvelope.envelopeTypeTxFeeBump(envelope);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/account.js
var Account = class {
  _accountId;
  sequence;
  /**
   * @param accountId - ID of the account (ex.
   *     `GB3KJPLFUYN5VL6R3GU3EGCGVCKFDSD7BEDX42HWG5BWFKB3KQGJJRMA`). If you
   *     provide a muxed account address, this will throw; use {@link
   *     MuxedAccount} instead.
   * @param sequence - current sequence number of the account
   */
  constructor(accountId, sequence) {
    if (StrKey.isValidMed25519PublicKey(accountId)) {
      throw new Error("accountId is an M-address; use MuxedAccount instead");
    }
    if (!StrKey.isValidEd25519PublicKey(accountId)) {
      throw new Error("accountId is invalid");
    }
    if (!(typeof sequence === "string")) {
      throw new Error("sequence must be of type string");
    }
    let parsed;
    try {
      parsed = new BigNumber2(sequence);
    } catch {
      throw new Error("sequence is not a valid number");
    }
    if (parsed.isNaN()) {
      throw new Error("sequence is not a valid number");
    }
    this._accountId = accountId;
    this.sequence = parsed;
  }
  /**
   * Returns Stellar account ID, ex.
   * `GB3KJPLFUYN5VL6R3GU3EGCGVCKFDSD7BEDX42HWG5BWFKB3KQGJJRMA`.
   */
  accountId() {
    return this._accountId;
  }
  /**
   * Returns sequence number for the account as a string
   */
  sequenceNumber() {
    return this.sequence.toString();
  }
  /**
   * Increments sequence number in this object by one.
   */
  incrementSequenceNumber() {
    this.sequence = this.sequence.plus(1);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/muxed_account.js
var MuxedAccount2 = class _MuxedAccount {
  account;
  _muxedXdr;
  _mAddress;
  _id;
  /**
   * @param baseAccount - the {@link Account} instance representing the
   *     underlying G... address
   * @param id - the ID of the muxed account, as a uint64 in decimal digits.
   *     Leading zeros are removed. At most 22 digits.
   */
  constructor(baseAccount, id) {
    const accountId = baseAccount.accountId();
    if (!StrKey.isValidEd25519PublicKey(accountId)) {
      throw new Error("accountId is invalid");
    }
    const canonicalId = canonicalUint64Id(id);
    this.account = baseAccount;
    this._muxedXdr = encodeMuxedAccount(accountId, canonicalId);
    this._mAddress = encodeMuxedAccountToAddress(this._muxedXdr);
    this._id = canonicalId;
  }
  /**
   * Parses an M-address into a MuxedAccount object.
   *
   * @param  mAddress    - an M-address to transform
   * @param  sequenceNum - the sequence number of the underlying {@link
   *     Account}, to use for the underlying base account {@link
   *     MuxedAccount.baseAccount}. If you're using the SDK, you can use
   *     `server.loadAccount` to fetch this if you don't know it.
   */
  static fromAddress(mAddress, sequenceNum) {
    const muxedAccount = decodeAddressToMuxedAccount(mAddress);
    const gAddress = extractBaseAddress(mAddress);
    if (muxedAccount.type !== "keyTypeMuxedEd25519") {
      throw new Error("accountId is invalid");
    }
    const id = muxedAccount.value.id.toString();
    return new _MuxedAccount(new Account(gAddress, sequenceNum), id);
  }
  /**
   * Returns the underlying account object shared among all muxed
   * accounts with this Stellar address.
   */
  baseAccount() {
    return this.account;
  }
  /**
   * Returns the M-address representing this account's (G-address, ID).
   */
  accountId() {
    return this._mAddress;
  }
  /**
   * Returns the uint64 ID of this muxed account as a string.
   */
  id() {
    return this._id;
  }
  /**
   * Updates the muxed account's ID, regenerating the M-address accordingly.
   *
   * @param id - the new muxed account ID, as a uint64 in decimal digits.
   *     Leading zeros are removed. At most 22 digits.
   */
  setId(id) {
    const canonicalId = canonicalUint64Id(id);
    this._muxedXdr = encodeMuxedAccount(this.account.accountId(), canonicalId);
    this._mAddress = encodeMuxedAccountToAddress(this._muxedXdr);
    this._id = canonicalId;
    return this;
  }
  /**
   * Returns the stringified sequence number for the underlying account.
   */
  sequenceNumber() {
    return this.account.sequenceNumber();
  }
  /**
   * Increments the underlying account's sequence number by one.
   */
  incrementSequenceNumber() {
    this.account.incrementSequenceNumber();
  }
  /**
   * Returns the XDR object representing this muxed account's
   * G-address and uint64 ID.
   */
  toXdrObject() {
    return this._muxedXdr;
  }
  /**
   * @deprecated Use {@link toXdrObject} instead.
   * Deprecated in version v17.0.0
   */
  toXDRObject() {
    return this.toXdrObject();
  }
  /**
   * Checks whether two muxed accounts are equal by comparing their M-addresses.
   *
   * @param otherMuxedAccount - the MuxedAccount to compare against
   */
  equals(otherMuxedAccount) {
    return this.accountId() === otherMuxedAccount.accountId();
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/sorobandata_builder.js
var SorobanDataBuilder = class _SorobanDataBuilder {
  _data;
  /**
   * @param sorobanData - either a base64-encoded string that represents an
   *      {@link xdr.SorobanTransactionData} instance or an XDR instance itself
   *      (it will be copied); if omitted or "falsy" (e.g. an empty string), it
   *      starts with an empty instance
   */
  constructor(sorobanData) {
    let data;
    if (!sorobanData) {
      data = new SorobanTransactionData({
        resources: new SorobanResources({
          footprint: new LedgerFootprint({ readOnly: [], readWrite: [] }),
          instructions: 0,
          diskReadBytes: 0,
          writeBytes: 0
        }),
        ext: SorobanTransactionDataExt.v0(),
        resourceFee: Int64(0)
      });
    } else if (typeof sorobanData === "string" || sorobanData instanceof Uint8Array) {
      data = _SorobanDataBuilder.fromXdr(sorobanData);
    } else {
      data = _SorobanDataBuilder.fromXdr(sorobanData.toXdr());
    }
    this._data = data;
  }
  /**
   * Decodes and builds a {@link xdr.SorobanTransactionData} instance.
   *
   * @param data - raw input to decode
   */
  static fromXdr(data) {
    if (typeof data === "string") {
      return SorobanTransactionData.fromXdr(data, "base64");
    } else {
      return SorobanTransactionData.fromXdr(data);
    }
  }
  /**
   * @deprecated Use {@link SorobanDataBuilder.fromXdr} instead.
   * Deprecated in version v17.0.0
   */
  static fromXDR(data) {
    return _SorobanDataBuilder.fromXdr(data);
  }
  replaceResources(next) {
    this._data = new SorobanTransactionData({
      resources: next,
      ext: this._data.ext,
      resourceFee: this._data.resourceFee
    });
  }
  /**
   * Sets the resource fee portion of the Soroban data.
   *
   * @param fee - the resource fee to set (int64)
   */
  setResourceFee(fee) {
    this._data = new SorobanTransactionData({
      resources: this._data.resources,
      ext: this._data.ext,
      resourceFee: Int64(fee)
    });
    return this;
  }
  /**
   * Sets up the resource metrics.
   *
   * You should almost NEVER need this, as its often generated / provided to you
   * by transaction simulation/preflight from a Soroban RPC server.
   *
   * @param cpuInstrs - number of CPU instructions
   * @param diskReadBytes - number of bytes being read from disk
   * @param writeBytes - number of bytes being written to disk/memory
   */
  setResources(cpuInstrs, diskReadBytes, writeBytes) {
    this.replaceResources(
      new SorobanResources({
        footprint: this._data.resources.footprint,
        instructions: cpuInstrs,
        diskReadBytes,
        writeBytes
      })
    );
    return this;
  }
  /**
   * Appends the given ledger keys to the existing storage access footprint.
   *
   * @param readOnly - read-only keys to add
   * @param readWrite - read-write keys to add
   */
  appendFootprint(readOnly, readWrite) {
    return this.setFootprint(
      this.getReadOnly().concat(readOnly),
      this.getReadWrite().concat(readWrite)
    );
  }
  /**
   * Sets the storage access footprint to be a certain set of ledger keys.
   *
   * You can also set each field explicitly via
   * {@link SorobanDataBuilder.setReadOnly} and
   * {@link SorobanDataBuilder.setReadWrite} or add to the existing footprint
   * via {@link SorobanDataBuilder.appendFootprint}.
   *
   * Passing `null|undefined` to either parameter will IGNORE the existing
   * values. If you want to clear them, pass `[]`, instead.
   *
   * @param readOnly - the set of ledger keys to set in the read-only portion of the transaction's `sorobanData`, or `null | undefined` to keep the existing keys
   * @param readWrite - the set of ledger keys to set in the read-write portion of the transaction's `sorobanData`, or `null | undefined` to keep the existing keys
   */
  setFootprint(readOnly, readWrite) {
    if (readOnly !== null) {
      this.setReadOnly(readOnly);
    }
    if (readWrite !== null) {
      this.setReadWrite(readWrite);
    }
    return this;
  }
  /**
   * Sets the read-only keys in the access footprint.
   *
   * @param readOnly - read-only keys in the access footprint
   */
  setReadOnly(readOnly) {
    this.replaceResources(
      new SorobanResources({
        footprint: new LedgerFootprint({
          readOnly: readOnly ?? [],
          readWrite: this._data.resources.footprint.readWrite
        }),
        instructions: this._data.resources.instructions,
        diskReadBytes: this._data.resources.diskReadBytes,
        writeBytes: this._data.resources.writeBytes
      })
    );
    return this;
  }
  /**
   * Sets the read-write keys in the access footprint.
   *
   * @param readWrite - read-write keys in the access footprint
   */
  setReadWrite(readWrite) {
    this.replaceResources(
      new SorobanResources({
        footprint: new LedgerFootprint({
          readOnly: this._data.resources.footprint.readOnly,
          readWrite: readWrite ?? []
        }),
        instructions: this._data.resources.instructions,
        diskReadBytes: this._data.resources.diskReadBytes,
        writeBytes: this._data.resources.writeBytes
      })
    );
    return this;
  }
  /**
   * Returns a copy of the final data structure.
   */
  build() {
    return SorobanTransactionData.fromXdr(this._data.toXdr());
  }
  //
  // getters follow
  //
  /** Returns the read-only storage access pattern. */
  getReadOnly() {
    return this.getFootprint().readOnly;
  }
  /** Returns the read-write storage access pattern. */
  getReadWrite() {
    return this.getFootprint().readWrite;
  }
  /** Returns the storage access pattern. */
  getFootprint() {
    return this._data.resources.footprint;
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/signerkey.js
var SignerKey = class {
  /**
   * Decodes a StrKey address into an xdr.SignerKey instance.
   *
   * Only ED25519 public keys (G...), pre-auth transactions (T...), hashes
   * (H...), and signed payloads (P...) can be signer keys.
   *
   * @param address - a StrKey-encoded signer address
   */
  static decodeAddress(address) {
    const vb = StrKey.getVersionByteForPrefix(address);
    if (vb === void 0) {
      throw new Error(`invalid signer key type (${vb})`);
    }
    const raw = decodeCheck(vb, address);
    switch (vb) {
      case "signedPayload": {
        const payloadLength = new DataView(
          raw.buffer,
          raw.byteOffset,
          raw.byteLength
        ).getUint32(32);
        return SignerKey$1.signerKeyTypeEd25519SignedPayload(
          new SignerKeyEd25519SignedPayload({
            ed25519: raw.subarray(0, 32),
            payload: raw.subarray(36, 36 + payloadLength)
          })
        );
      }
      case "ed25519PublicKey":
        return SignerKey$1.signerKeyTypeEd25519(raw);
      case "preAuthTx":
        return SignerKey$1.signerKeyTypePreAuthTx(raw);
      case "sha256Hash":
        return SignerKey$1.signerKeyTypeHashX(raw);
      default:
        throw new Error(`invalid signer key type (${vb})`);
    }
  }
  /**
   * Encodes a signer key into its StrKey equivalent.
   *
   * @param signerKey - the signer
   */
  static encodeSignerKey(signerKey) {
    let strkeyType;
    let raw;
    switch (signerKey.type) {
      case "signerKeyTypeEd25519":
        strkeyType = "ed25519PublicKey";
        raw = signerKey.value.toBytes();
        break;
      case "signerKeyTypePreAuthTx":
        strkeyType = "preAuthTx";
        raw = signerKey.value.toBytes();
        break;
      case "signerKeyTypeHashX":
        strkeyType = "sha256Hash";
        raw = signerKey.value.toBytes();
        break;
      case "signerKeyTypeEd25519SignedPayload":
        strkeyType = "signedPayload";
        raw = signerKey.value.toXdr("raw");
        break;
      default:
        throw new Error(
          `invalid SignerKey (type: ${signerKey.type})`
        );
    }
    return encodeCheck(strkeyType, raw);
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/contract.js
var Contract = class {
  _id;
  /**
   * @param contractId - ID of the contract (ex.
   *     `CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE`).
   */
  constructor(contractId) {
    try {
      this._id = StrKey.decodeContract(contractId);
    } catch {
      if (StrKey.isValidMuxedContract(contractId)) {
        throw new Error(
          `Invalid contract ID: ${contractId} is a muxed contract address; use its base address (C...)`
        );
      }
      throw new Error(`Invalid contract ID: ${contractId}`);
    }
  }
  /**
   * Returns Stellar contract ID as a strkey, ex.
   * `CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE`.
   */
  contractId() {
    return StrKey.encodeContract(this._id);
  }
  /** Returns the ID as a strkey (C...). */
  toString() {
    return this.contractId();
  }
  /** Returns the wrapped address of this contract. */
  address() {
    return Address.contract(this._id);
  }
  /**
   * Returns an operation that will invoke this contract call.
   *
   * @param method - name of the method to call
   * @param params - arguments to pass to the method, as an array of xdr.ScVal
   *
   * @see Operation.invokeHostFunction
   * @see Operation.invokeContractFunction
   * @see Operation.createCustomContract
   * @see Operation.createStellarAssetContract
   * @see Operation.uploadContractWasm
   */
  call(method, ...params) {
    return Operation2.invokeContractFunction({
      contract: this.address().toString(),
      function: method,
      args: params
    });
  }
  /**
   * Returns the read-only footprint entries necessary for any invocations to
   * this contract, for convenience when manually adding it to your
   * transaction's overall footprint or doing bump/restore operations.
   */
  getFootprint() {
    return LedgerKey.contractData(
      new LedgerKeyContractData({
        contract: this.address().toScAddress(),
        key: ScVal.scvLedgerKeyContractInstance(),
        durability: ContractDataDurability.persistent
      })
    );
  }
};

// node_modules/@stellar/stellar-sdk/lib/esm/base/numbers/xdr_large_int.js
var SIZE = {
  i64: 64,
  u64: 64,
  timepoint: 64,
  duration: 64,
  i128: 128,
  u128: 128,
  i256: 256,
  u256: 256
};
var SIGNED = {
  i64: true,
  i128: true,
  i256: true,
  u64: false,
  u128: false,
  u256: false,
  timepoint: false,
  duration: false
};
function assertInRange(value, name, bits, signed) {
  if (!signed && value < 0n) {
    throw new RangeError(`expected a positive value, got: ${value}`);
  }
  const [min, max] = intRange(signed, bits);
  if (value < min || value > max) {
    throw new RangeError(
      `bigint value ${value} for ${name} out of range [${min}, ${max}]`
    );
  }
}
var XdrLargeInt = class _XdrLargeInt {
  /** The underlying bigint value (always exact, untruncated). */
  value;
  type;
  /**
   * @param type - specifies a data type to use to represent the integer, one
   *    of: 'i64', 'u64', 'i128', 'u128', 'i256', 'u256', 'timepoint', and 'duration'
   *    (see {@link XdrLargeInt.isType})
   * @param values - a single integer-like value, or a list of slices in
   *    **little-endian** order (parts[0] is the least-significant slice),
   *    matching the legacy `LargeInt` contract — e.g.
   *    `new XdrLargeInt("i128", [parts.lo, parts.hi])`. Slice width is
   *    `SIZE[type] / values.length`; each slice must fit its width or a
   *    `RangeError` is thrown.
   */
  constructor(type, values) {
    if (!_XdrLargeInt.isType(type)) {
      throw new TypeError(`invalid type: ${type}`);
    }
    const parts = (Array.isArray(values) ? values : [values]).map(
      (i) => {
        if (typeof i === "bigint") return i;
        if (typeof i === "object" && i !== null && "toBigInt" in i && typeof i.toBigInt === "function") {
          return BigInt(i.toBigInt());
        }
        return BigInt(i);
      }
    );
    const value = combineParts(parts, SIZE[type], SIGNED[type]);
    if (parts.length === 1) {
      assertInRange(value, type, SIZE[type], SIGNED[type]);
    }
    this.value = value;
    this.type = type;
  }
  /**
   * Converts to a native JS number.
   *
   * @throws a `RangeError` if the value can't fit into a Number
   */
  toNumber() {
    const bi = this.value;
    if (bi > Number.MAX_SAFE_INTEGER || bi < Number.MIN_SAFE_INTEGER) {
      throw RangeError(
        `value ${bi} not in range for Number [${Number.MIN_SAFE_INTEGER}, ${Number.MAX_SAFE_INTEGER}]`
      );
    }
    return Number(bi);
  }
  /** Converts to a native BigInt. */
  toBigInt() {
    return this.value;
  }
  /**
   * The integer encoded with `ScValType = I64`.
   *
   * @throws a `RangeError` if the value cannot fit in 64 bits
   */
  toI64() {
    this._sizeCheck(64);
    const v = this.value;
    assertInRange(v, "i64", 64, true);
    return ScVal.scvI64(v);
  }
  /** The integer encoded with `ScValType = U64` */
  toU64() {
    this._sizeCheck(64);
    return ScVal.scvU64(BigInt.asUintN(64, this.value));
  }
  /** The integer encoded with `ScValType = Timepoint` */
  toTimepoint() {
    this._sizeCheck(64);
    return ScVal.scvTimepoint(BigInt.asUintN(64, this.value));
  }
  /** The integer encoded with `ScValType = Duration` */
  toDuration() {
    this._sizeCheck(64);
    return ScVal.scvDuration(BigInt.asUintN(64, this.value));
  }
  /**
   * The integer encoded with `ScValType = I128`.
   *
   * @throws a `RangeError` if the value cannot fit in 128 bits
   */
  toI128() {
    this._sizeCheck(128);
    const v = this.value;
    assertInRange(v, "i128", 128, true);
    return ScVal.scvI128(
      new Int128Parts({
        hi: BigInt.asIntN(64, v >> 64n),
        lo: BigInt.asUintN(64, v)
      })
    );
  }
  /**
   * The integer encoded with `ScValType = U128`.
   *
   * @throws a `RangeError` if the value cannot fit in 128 bits
   */
  toU128() {
    this._sizeCheck(128);
    const v = this.value;
    return ScVal.scvU128(
      new Uint128Parts({
        hi: BigInt.asUintN(64, v >> 64n),
        lo: BigInt.asUintN(64, v)
      })
    );
  }
  /**
   * The integer encoded with `ScValType = I256`
   *
   * @throws a `RangeError` if the value cannot fit in a signed 256-bit integer
   */
  toI256() {
    const v = this.value;
    assertInRange(v, "i256", 256, true);
    return ScVal.scvI256(
      new Int256Parts({
        hiHi: BigInt.asIntN(64, v >> 192n),
        hiLo: BigInt.asUintN(64, v >> 128n),
        loHi: BigInt.asUintN(64, v >> 64n),
        loLo: BigInt.asUintN(64, v)
      })
    );
  }
  /**
   * The integer encoded with `ScValType = U256`
   *
   * Note: No size check needed - U256 is the largest unsigned type.
   */
  toU256() {
    const v = this.value;
    return ScVal.scvU256(
      new Uint256Parts({
        hiHi: BigInt.asUintN(64, v >> 192n),
        hiLo: BigInt.asUintN(64, v >> 128n),
        loHi: BigInt.asUintN(64, v >> 64n),
        loLo: BigInt.asUintN(64, v)
      })
    );
  }
  /** The smallest interpretation of the stored value */
  toScVal() {
    switch (this.type) {
      case "i64":
        return this.toI64();
      case "i128":
        return this.toI128();
      case "i256":
        return this.toI256();
      case "u64":
        return this.toU64();
      case "u128":
        return this.toU128();
      case "u256":
        return this.toU256();
      case "timepoint":
        return this.toTimepoint();
      case "duration":
        return this.toDuration();
      default:
        throw TypeError(`invalid type: ${this.type}`);
    }
  }
  /** Returns the primitive value of this integer. */
  valueOf() {
    return this.value;
  }
  /** Returns the string representation of this integer. */
  toString() {
    return this.value.toString();
  }
  /** Returns a JSON-friendly representation with `value` and `type` fields. */
  toJson() {
    return {
      value: this.value.toString(),
      type: this.type
    };
  }
  /**
   * JavaScript-standard `JSON.stringify` hook. Without it, stringify would
   * enumerate the bigint `value` field and throw a TypeError.
   */
  toJSON() {
    return this.toJson();
  }
  _sizeCheck(bits) {
    if (SIZE[this.type] > bits) {
      throw RangeError(`cannot encode ${this.type} as ${bits} bits`);
    }
  }
  /** Returns true if the given string is a valid XDR large integer type name. */
  static isType(type) {
    switch (type) {
      case "i64":
      case "i128":
      case "i256":
      case "u64":
      case "u128":
      case "u256":
      case "timepoint":
      case "duration":
        return true;
      default:
        return false;
    }
  }
  /**
   * Convert the raw `ScValType` string (e.g. 'scvI128', generated by the XDR)
   * to a type description for {@link XdrLargeInt} construction (e.g. 'i128')
   *
   * @param scvType - the `xdr.ScValType` as a string
   * @returns the corresponding {@link ScIntType} if it's an integer type, or
   *    `undefined` if it's not an integer type
   */
  static getType(scvType) {
    const type = scvType.slice(3).toLowerCase();
    if (this.isType(type)) {
      return type;
    }
    return void 0;
  }
};
function combineParts(parts, totalBits, signed) {
  if (parts.length === 0) {
    throw new RangeError("expected at least one slice value, got none");
  }
  if (parts.length === 1) return parts[0];
  if (totalBits % parts.length !== 0) {
    throw new TypeError(
      `${parts.length} slices do not evenly divide ${totalBits} bits`
    );
  }
  const sliceBits = totalBits / parts.length;
  const width = BigInt(sliceBits);
  let value = 0n;
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    if (BigInt.asUintN(sliceBits, p) !== p && BigInt.asIntN(sliceBits, p) !== p) {
      throw new RangeError(
        `slice value ${p} does not fit in ${sliceBits} bits`
      );
    }
    value = value << width | BigInt.asUintN(sliceBits, p);
  }
  return signed ? BigInt.asIntN(totalBits, value) : value;
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/numbers/index.js
function scValToBigInt(scv) {
  const switchName = scv.type;
  const scIntType = XdrLargeInt.getType(switchName);
  const value = "value" in scv ? scv.value : null;
  if (value === null) {
    throw TypeError(`unexpected null value for ${switchName}`);
  }
  switch (switchName) {
    case "scvU32":
    case "scvI32":
      return BigInt(value);
    case "scvU64":
    case "scvI64":
    case "scvTimepoint":
    case "scvDuration":
      if (scIntType === void 0) {
        throw TypeError(`invalid integer type for ${switchName}`);
      }
      return new XdrLargeInt(scIntType, value).toBigInt();
    case "scvU128":
    case "scvI128": {
      if (scIntType === void 0) {
        throw TypeError(`invalid integer type for ${switchName}`);
      }
      const parts = value;
      return new XdrLargeInt(scIntType, [parts.lo, parts.hi]).toBigInt();
    }
    case "scvU256":
    case "scvI256": {
      if (scIntType === void 0) {
        throw TypeError(`invalid integer type for ${switchName}`);
      }
      const parts = value;
      return new XdrLargeInt(scIntType, [
        parts.loLo,
        parts.loHi,
        parts.hiLo,
        parts.hiHi
      ]).toBigInt();
    }
    default:
      throw TypeError(`expected integer type, got ${switchName}`);
  }
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/numbers/sc_int.js
var ScInt = class extends XdrLargeInt {
  /**
   * @param value - a single, integer-like value which will
   *    be interpreted in the smallest appropriate XDR type supported by Stellar
   *    (64, 128, or 256 bit integer values). signed values are supported, though
   *    they are sanity-checked against `opts.type`. if you need 32-bit values,
   *    you can construct them directly without needing this wrapper, e.g.
   *    `xdr.ScVal.scvU32(1234)`.
   * @param opts - an optional object controlling optional parameters
   *   - `type`: specify a type ('i64', 'u64', 'i128', 'u128', 'i256',
   *     or 'u256') to override the default type selection. If not specified, the
   *     smallest type that fits the value is used.
   */
  constructor(value, opts) {
    const bigValue = BigInt(value);
    const signed = bigValue < 0n;
    let type = opts?.type ?? "";
    if (type.startsWith("u") && signed) {
      throw TypeError(`specified type ${opts?.type} yet negative (${value})`);
    }
    if (type === "") {
      type = signed ? "i" : "u";
      const bitlen = nearestBigIntSize(bigValue);
      switch (bitlen) {
        case 64:
        case 128:
        case 256:
          type += bitlen.toString();
          break;
        default:
          throw RangeError(
            `expected 64/128/256 bits for input (${value}), got ${bitlen}`
          );
      }
    }
    super(type, bigValue);
  }
};
function nearestBigIntSize(bigI) {
  if (bigI < 0n) {
    const abs = -bigI;
    const bitlen2 = (abs - 1n).toString(2).length + 1;
    return [64, 128, 256].find((len) => bitlen2 <= len) ?? bitlen2;
  }
  const bitlen = bigI.toString(2).length;
  return [64, 128, 256].find((len) => bitlen <= len) ?? bitlen;
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/scval.js
function nativeToScVal(val, opts = {}) {
  switch (typeof val) {
    case "object": {
      if (val === null) {
        return ScVal.scvVoid();
      }
      if (ScVal.is(val)) {
        return val;
      }
      if (val instanceof Address) {
        return val.toScVal();
      }
      if (val instanceof Keypair) {
        return nativeToScVal(val.publicKey(), { type: "address" });
      }
      if (val instanceof Contract) {
        return val.address().toScVal();
      }
      if (val instanceof Uint8Array) {
        const copy = Uint8Array.from(val);
        switch (opts?.type ?? "bytes") {
          case "bytes":
            return ScVal.scvBytes(new ScBytes(copy));
          // Pass the bytes through unchanged — the string factories accept
          // Uint8Array, and decoding to a JS string first would mangle
          // non-UTF-8 content into U+FFFD replacement characters.
          case "symbol":
            return ScVal.scvSymbol(copy);
          case "string":
            return ScVal.scvString(copy);
          default:
            throw new TypeError(
              `invalid type (${JSON.stringify(opts.type)}) specified for bytes-like value`
            );
        }
      }
      if (Array.isArray(val)) {
        return ScVal.scvVec(
          val.map((v, idx) => {
            if (Array.isArray(opts.type)) {
              return nativeToScVal(
                v,
                // only include a `{ type: ... }` if it's present (safer than
                // `{type: undefined}`)
                {
                  ...opts.type.length > idx && {
                    type: opts.type[idx]
                  }
                }
              );
            }
            return nativeToScVal(v, opts);
          })
        );
      }
      if (val instanceof Map) {
        let uniformKeyType = null;
        let uniformValType = null;
        let perKeySpec = null;
        if (Array.isArray(opts.type)) {
          if (opts.type.length > 2) {
            throw new TypeError(
              `expected a [keyType, valType] pair for a Map, got ${JSON.stringify(opts.type)}`
            );
          }
          [uniformKeyType = null, uniformValType = null] = opts.type;
        } else if (typeof opts.type === "object" && opts.type !== null) {
          perKeySpec = opts.type;
        } else if (opts.type !== void 0) {
          throw new TypeError(
            `invalid type (${JSON.stringify(opts.type)}) specified for a Map`
          );
        }
        const entries = [];
        for (const [k, v] of val) {
          let keyType = uniformKeyType;
          let valType = uniformValType;
          if (perKeySpec && typeof k === "string" && Object.hasOwn(perKeySpec, k)) {
            [keyType = null, valType = null] = perKeySpec[k] ?? [];
          }
          entries.push(
            new ScMapEntry({
              key: nativeToScVal(k, keyType ? { type: keyType } : {}),
              val: nativeToScVal(v, valType ? { type: valType } : {})
            })
          );
        }
        return scvSortedMap(entries);
      }
      if (Object.getPrototypeOf(val) !== Object.prototype) {
        throw new TypeError(
          `cannot interpret ${val.constructor?.name} value as ScVal (${JSON.stringify(val)})`
        );
      }
      const mapTypeSpec = opts?.type ?? {};
      return scvSortedMap(
        Object.entries(val).map(([k, v]) => {
          const [keyType, valType] = Object.hasOwn(mapTypeSpec, k) ? mapTypeSpec[k] ?? [null, null] : [null, null];
          const keyOpts = keyType ? { type: keyType } : {};
          const valOpts = valType ? { type: valType } : {};
          return new ScMapEntry({
            key: nativeToScVal(k, keyOpts),
            val: nativeToScVal(v, valOpts)
          });
        })
      );
    }
    case "number":
    case "bigint": {
      const bigintVal = BigInt(val);
      switch (opts?.type) {
        case "u32":
          if (bigintVal < BigInt(Uint32.MIN_VALUE) || bigintVal > BigInt(Uint32.MAX_VALUE)) {
            throw new TypeError(`invalid value (${val}) for type u32`);
          }
          return ScVal.scvU32(Number(val));
        case "i32":
          if (bigintVal < BigInt(Int32.MIN_VALUE) || bigintVal > BigInt(Int32.MAX_VALUE)) {
            throw new TypeError(`invalid value (${val}) for type i32`);
          }
          return ScVal.scvI32(Number(val));
      }
      return new ScInt(val, { type: opts?.type }).toScVal();
    }
    case "string": {
      const optType = opts?.type ?? "string";
      switch (optType) {
        case "string":
          return ScVal.scvString(val);
        case "symbol":
          return ScVal.scvSymbol(val);
        case "address":
          return new Address(val).toScVal();
        case "u32": {
          const bigintVal = BigInt(val);
          if (bigintVal < BigInt(Uint32.MIN_VALUE) || bigintVal > BigInt(Uint32.MAX_VALUE)) {
            throw new TypeError(`invalid value (${val}) for type u32`);
          }
          return ScVal.scvU32(Number(bigintVal));
        }
        case "i32": {
          const bigintVal = BigInt(val);
          if (bigintVal < BigInt(Int32.MIN_VALUE) || bigintVal > BigInt(Int32.MAX_VALUE)) {
            throw new TypeError(`invalid value (${val}) for type i32`);
          }
          return ScVal.scvI32(Number(bigintVal));
        }
        default:
          if (XdrLargeInt.isType(optType)) {
            return new XdrLargeInt(optType, val).toScVal();
          }
          throw new TypeError(
            `invalid type (${JSON.stringify(opts.type)}) specified for string value`
          );
      }
    }
    case "boolean":
      return ScVal.scvBool(val);
    case "undefined":
      return ScVal.scvVoid();
    default:
      throw new TypeError(
        `failed to convert typeof ${typeof val} (${JSON.stringify(val)})`
      );
  }
}
function scvSortedMap(items) {
  const sorted = Array.from(items).sort((a, b) => compareScVal(a.key, b.key));
  return ScVal.scvMap(sorted);
}
function compareScVal(a, b) {
  if (a.type !== b.type) {
    return ScValType[a.type].value - ScValType[b.type].value;
  }
  switch (a.type) {
    case "scvBool":
      return Number(a.b) - Number(b.b);
    case "scvVoid":
    case "scvLedgerKeyContractInstance":
      return 0;
    case "scvU32":
    case "scvI32":
    case "scvU64":
    case "scvI64":
    case "scvTimepoint":
    case "scvDuration":
    case "scvU128":
    case "scvI128":
    case "scvU256":
    case "scvI256":
      return compareBigInts(scValToBigInt(a), scValToBigInt(b));
    case "scvBytes":
      return compareUint8Arrays(a.bytes.value, b.bytes.value);
    case "scvString":
      return compareUint8Arrays(a.str.bytes, b.str.bytes);
    case "scvSymbol":
      return compareUint8Arrays(a.sym.bytes, b.sym.bytes);
    case "scvExecutableTag":
      return compareUint8Arrays(
        a.executableTag.bytes,
        b.executableTag.bytes
      );
    case "scvVec":
      return compareOptionalLists(a.vec, b.vec, compareScVal);
    case "scvMap":
      return compareOptionalLists(
        a.map,
        b.map,
        (x, y) => compareScVal(x.key, y.key) || compareScVal(x.val, y.val)
      );
    case "scvLedgerKeyNonce":
      return compareBigInts(a.nonceKey.nonce, b.nonceKey.nonce);
    // Errors and addresses hold only fixed-size unsigned fields, so their XDR
    // bytes sort the same as their values. Contract instances are never
    // sensible map keys, so best-effort byte order is enough there.
    default:
      return compareUint8Arrays(a.toXdr(), b.toXdr());
  }
}
function compareBigInts(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
function compareOptionalLists(a, b, compare2) {
  if (a === null || b === null) {
    return Number(a !== null) - Number(b !== null);
  }
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const result = compare2(a[i], b[i]);
    if (result !== 0) return result;
  }
  return a.length - b.length;
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/transaction_builder.js
var UINT32_MAX = 4294967295;
var MAX_RESOURCE_FEE = 2n ** 50n;
function checkResourceFee(resourceFee) {
  if (resourceFee < 0n || resourceFee > MAX_RESOURCE_FEE) {
    throw new Error(
      `Invalid resourceFee ${resourceFee}: must be between 0 and ${MAX_RESOURCE_FEE}`
    );
  }
}
var SOROBAN_OPERATION_TYPES = /* @__PURE__ */ new Set([
  "invokeHostFunction",
  "extendFootprintTtl",
  "restoreFootprint"
]);
var BASE_FEE = "100";
var TransactionBuilder = class _TransactionBuilder {
  source;
  operations;
  baseFee;
  timebounds;
  ledgerbounds;
  minAccountSequence;
  minAccountSequenceAge;
  minAccountSequenceLedgerGap;
  extraSigners;
  memo;
  networkPassphrase;
  sorobanData;
  /**
   * @param sourceAccount - source account for this transaction
   * @param opts - options object (see {@link TransactionBuilderOptions})
   */
  constructor(sourceAccount, opts = {}) {
    if (!sourceAccount) {
      throw new Error("must specify source account for the transaction");
    }
    if (opts.fee === void 0) {
      throw new Error("must specify fee for the transaction (in stroops)");
    }
    this.source = sourceAccount;
    this.operations = [];
    this.baseFee = opts.fee;
    if (opts.timebounds) {
      const minTime = toEpochSeconds(opts.timebounds.minTime);
      const maxTime = toEpochSeconds(opts.timebounds.maxTime);
      if (minTime !== void 0 && minTime < 0) {
        throw new Error("min_time cannot be negative");
      }
      if (maxTime !== void 0 && maxTime < 0) {
        throw new Error("max_time cannot be negative");
      }
      if (minTime !== void 0 && maxTime !== void 0 && maxTime > 0 && minTime > maxTime) {
        throw new Error("min_time cannot be greater than max_time");
      }
      this.timebounds = { ...opts.timebounds };
    } else {
      this.timebounds = null;
    }
    if (opts.ledgerbounds) {
      const minLedger = opts.ledgerbounds.minLedger;
      const maxLedger = opts.ledgerbounds.maxLedger;
      if (minLedger !== void 0 && minLedger < 0) {
        throw new Error("min_ledger cannot be negative");
      }
      if (maxLedger !== void 0 && maxLedger < 0) {
        throw new Error("max_ledger cannot be negative");
      }
      if (minLedger !== void 0 && maxLedger !== void 0 && maxLedger > 0 && minLedger > maxLedger) {
        throw new Error("min_ledger cannot be greater than max_ledger");
      }
      this.ledgerbounds = { ...opts.ledgerbounds };
    } else {
      this.ledgerbounds = null;
    }
    this.minAccountSequence = opts.minAccountSequence || null;
    this.minAccountSequenceAge = opts.minAccountSequenceAge !== void 0 ? opts.minAccountSequenceAge : null;
    this.minAccountSequenceLedgerGap = opts.minAccountSequenceLedgerGap !== void 0 ? opts.minAccountSequenceLedgerGap : null;
    this.extraSigners = opts.extraSigners ? [...opts.extraSigners] : null;
    this.memo = opts.memo || Memo.none();
    this.networkPassphrase = opts.networkPassphrase || null;
    this.sorobanData = opts.sorobanData ? new SorobanDataBuilder(opts.sorobanData).build() : null;
  }
  /**
   * Creates a builder instance using an existing {@link Transaction} as a
   * template, ignoring any existing envelope signatures.
   *
   * Note that the sequence number WILL be cloned, so EITHER this transaction or
   * the one it was cloned from will be valid. This is useful in situations
   * where you are constructing a transaction in pieces and need to make
   * adjustments as you go (for example, when filling out Soroban resource
   * information).
   *
   * @param tx - a "template" transaction to clone exactly
   * @param opts - additional options to override the clone, e.g.
   *    `{fee: '1000'}` will override the existing base fee derived from `tx` (see
   *    the {@link TransactionBuilder} constructor for detailed options)
   *
   * @remarks
   * **Warning:** This does not clone the transaction's
   *    {@link xdr.SorobanTransactionData} (if applicable), use
   *    {@link SorobanDataBuilder} and {@link TransactionBuilder.setSorobanData}
   *    as needed, instead..
   *
   * **TODO:** This cannot clone {@link FeeBumpTransaction}s, yet.
   *
   * @throws If the transaction's `resourceFee` is below 0 or above 2^50.
   */
  static cloneFrom(tx, opts = {}) {
    if (!(tx instanceof Transaction2)) {
      throw new TypeError(`expected a 'Transaction', got: ${String(tx)}`);
    }
    const sequenceNum = (BigInt(tx.sequence) - 1n).toString();
    let source;
    if (StrKey.isValidMed25519PublicKey(tx.source)) {
      source = MuxedAccount2.fromAddress(tx.source, sequenceNum);
    } else if (StrKey.isValidEd25519PublicKey(tx.source)) {
      source = new Account(tx.source, sequenceNum);
    } else {
      throw new TypeError(`unsupported tx source account: ${tx.source}`);
    }
    if (tx.operations.length === 0) {
      throw new Error(
        "cannot clone a transaction with no operations: per-operation base fee cannot be determined"
      );
    }
    let sorobanData;
    const envelope = tx.toEnvelope();
    if (envelope.type === "envelopeTypeTx") {
      const ext = envelope.value.tx.ext;
      sorobanData = ext.type === "sorobanData" ? ext.value : void 0;
    }
    let totalFee = parseInt(tx.fee, 10);
    let zeroInclusionFee = false;
    if (sorobanData) {
      checkResourceFee(sorobanData.resourceFee);
      const resourceFee = Number(sorobanData.resourceFee);
      zeroInclusionFee = totalFee === resourceFee;
      if (totalFee - resourceFee > 0) {
        totalFee -= resourceFee;
      }
    }
    const unscaledFee = Math.floor(totalFee / tx.operations.length);
    const builderOpts = {
      fee: (zeroInclusionFee ? 0 : unscaledFee || BASE_FEE).toString(),
      memo: tx.memo,
      networkPassphrase: tx.networkPassphrase
    };
    if (tx.timeBounds) {
      builderOpts.timebounds = tx.timeBounds;
    }
    if (tx.ledgerBounds) {
      builderOpts.ledgerbounds = tx.ledgerBounds;
    }
    if (tx.minAccountSequence) {
      builderOpts.minAccountSequence = tx.minAccountSequence;
    }
    if (tx.minAccountSequenceAge !== void 0) {
      builderOpts.minAccountSequenceAge = tx.minAccountSequenceAge;
    }
    if (tx.minAccountSequenceLedgerGap !== void 0) {
      builderOpts.minAccountSequenceLedgerGap = tx.minAccountSequenceLedgerGap;
    }
    if (tx.extraSigners) {
      builderOpts.extraSigners = tx.extraSigners.map(
        (s) => SignerKey.encodeSignerKey(s)
      );
    }
    Object.assign(builderOpts, opts);
    const builder = new _TransactionBuilder(source, builderOpts);
    tx.tx.operations.forEach((op) => builder.addOperation(op));
    return builder;
  }
  /**
   * Adds an operation to the transaction.
   *
   * @param operation - The xdr operation object, use {@link
   *     Operation} static methods.
   */
  addOperation(operation) {
    this.operations.push(operation);
    return this;
  }
  /**
   * Adds an operation to the transaction at a specific index.
   *
   * @param operation - The xdr operation object to add, use {@link Operation} static methods.
   * @param index - The index at which to insert the operation.
   */
  addOperationAt(operation, index) {
    this.operations.splice(index, 0, operation);
    return this;
  }
  /**
   * Removes the operations from the builder (useful when cloning).
   */
  clearOperations() {
    this.operations = [];
    return this;
  }
  /**
   * Removes the operation at the specified index from the transaction.
   *
   * @param index - The index of the operation to remove.
   */
  clearOperationAt(index) {
    this.operations.splice(index, 1);
    return this;
  }
  /**
   * Adds a memo to the transaction.
   * @param memo - {@link Memo} object
   */
  addMemo(memo) {
    this.memo = memo;
    return this;
  }
  /**
   * Sets a timeout precondition on the transaction.
   *
   *  Because of the distributed nature of the Stellar network it is possible
   *  that the status of your transaction will be determined after a long time
   *  if the network is highly congested. If you want to be sure to receive the
   *  status of the transaction within a given period you should set the
   *  {@link xdr.TimeBounds} with `maxTime` on the transaction (this is what `setTimeout`
   *  does internally; if there's `minTime` set but no `maxTime` it will be
   *  added).
   *
   *  A call to `TransactionBuilder.setTimeout` is **required** if Transaction
   *  does not have `max_time` set. If you don't want to set timeout, use
   *  {@link TimeoutInfinite}. In general you should set
   *  {@link TimeoutInfinite} only in smart contracts.
   *
   *  Please note that Horizon may still return <code>504 Gateway Timeout</code>
   *  error, even for short timeouts. In such case you need to resubmit the same
   *  transaction again without making any changes to receive a status. This
   *  method is using the machine system time (UTC), make sure it is set
   *  correctly.
   *
   * @param timeoutSeconds - Number of seconds the transaction is good.
   *     Can't be negative. If the value is {@link TimeoutInfinite}, the
   *     transaction is good indefinitely. An existing `minTime` is kept in
   *     both cases, and a timeout that ends before it throws.
   *
   * @see {@link TimeoutInfinite}
   * @see https://developers.stellar.org/docs/tutorials/handling-errors/
   */
  setTimeout(timeoutSeconds) {
    if (this.timebounds !== null && Number(this.timebounds.maxTime) > 0) {
      throw new Error(
        "TimeBounds.max_time has been already set - setting timeout would overwrite it."
      );
    }
    if (timeoutSeconds < 0) {
      throw new Error("timeout cannot be negative");
    }
    const minTime = this.timebounds?.minTime ?? 0;
    if (timeoutSeconds > 0) {
      const timeoutTimestamp = Math.floor(Date.now() / 1e3) + timeoutSeconds;
      const minSeconds = toEpochSeconds(minTime) ?? 0;
      if (minSeconds > timeoutTimestamp) {
        throw new Error(
          `timeout ends before min_time (${timeoutTimestamp} < ${minSeconds})`
        );
      }
      this.timebounds = { minTime, maxTime: timeoutTimestamp };
    } else {
      this.timebounds = { minTime, maxTime: 0 };
    }
    return this;
  }
  /**
   * If you want to prepare a transaction which will become valid at some point
   * in the future, or be invalid after some time, you can set a timebounds
   * precondition. Internally this will set the `minTime`, and `maxTime`
   * preconditions. Conflicts with `setTimeout`, so use one or the other.
   *
   * @param minEpochOrDate - Either a JS Date object, or a number
   *     of UNIX epoch seconds. The transaction is valid after this timestamp.
   *     Can't be negative. If the value is `0`, the transaction is valid
   *     immediately.
   * @param maxEpochOrDate - Either a JS Date object, or a number
   *     of UNIX epoch seconds. The transaction is valid until this timestamp.
   *     Can't be negative. If the value is `0`, the transaction is valid
   *     indefinitely.
   */
  setTimebounds(minEpochOrDate, maxEpochOrDate) {
    if (typeof minEpochOrDate === "number") {
      minEpochOrDate = new Date(minEpochOrDate * 1e3);
    }
    if (typeof maxEpochOrDate === "number") {
      maxEpochOrDate = new Date(maxEpochOrDate * 1e3);
    }
    if (this.timebounds !== null) {
      throw new Error(
        "TimeBounds has been already set - setting timebounds would overwrite it."
      );
    }
    const minTime = Math.floor(minEpochOrDate.valueOf() / 1e3);
    const maxTime = Math.floor(maxEpochOrDate.valueOf() / 1e3);
    if (minTime < 0) {
      throw new Error("min_time cannot be negative");
    }
    if (maxTime < 0) {
      throw new Error("max_time cannot be negative");
    }
    if (maxTime > 0 && minTime > maxTime) {
      throw new Error("min_time cannot be greater than max_time");
    }
    this.timebounds = { minTime, maxTime };
    return this;
  }
  /**
   * If you want to prepare a transaction which will only be valid within some
   * range of ledgers, you can set a ledgerbounds precondition.
   * Internally this will set the `minLedger` and `maxLedger` preconditions.
   *
   * @param minLedger - The minimum ledger this transaction is valid at
   *     or after. Cannot be negative. If the value is `0` (the default), the
   *     transaction is valid immediately.
   *
   * @param maxLedger - The maximum ledger this transaction is valid
   *     before. Cannot be negative. If the value is `0`, the transaction is
   *     valid indefinitely.
   */
  setLedgerbounds(minLedger, maxLedger) {
    if (this.ledgerbounds !== null) {
      throw new Error(
        "LedgerBounds has been already set - setting ledgerbounds would overwrite it."
      );
    }
    if (minLedger < 0) {
      throw new Error("min_ledger cannot be negative");
    }
    if (maxLedger < 0) {
      throw new Error("max_ledger cannot be negative");
    }
    if (maxLedger > 0 && minLedger > maxLedger) {
      throw new Error("min_ledger cannot be greater than max_ledger");
    }
    this.ledgerbounds = { minLedger, maxLedger };
    return this;
  }
  /**
   * If you want to prepare a transaction which will be valid only while the
   * account sequence number is
   *
   * ```
   * minAccountSequence <= sourceAccountSequence < tx.seqNum
   * ```
   *
   * Note that after execution the account's sequence number is always raised to
   * `tx.seqNum`. Internally this will set the `minAccountSequence`
   * precondition.
   *
   * @param minAccountSequence - The minimum source account sequence
   *     number this transaction is valid for. If the value is `0` (the
   *     default), the transaction is valid when
   *     `sourceAccount's sequence number == tx.seqNum - 1`.
   */
  setMinAccountSequence(minAccountSequence) {
    if (this.minAccountSequence !== null) {
      throw new Error(
        "min_account_sequence has been already set - setting min_account_sequence would overwrite it."
      );
    }
    this.minAccountSequence = minAccountSequence;
    return this;
  }
  /**
   * For the transaction to be valid, the current ledger time must be at least
   * `minAccountSequenceAge` greater than sourceAccount's `sequenceTime`.
   * Internally this will set the `minAccountSequenceAge` precondition.
   *
   * @param durationInSeconds - The minimum amount of time between
   *     source account sequence time and the ledger time when this transaction
   *     will become valid. If the value is `0`, the transaction is unrestricted
   *     by the account sequence age. Cannot be negative.
   */
  setMinAccountSequenceAge(durationInSeconds) {
    if (typeof durationInSeconds !== "bigint") {
      throw new Error("min_account_sequence_age must be a bigint");
    }
    if (this.minAccountSequenceAge !== null) {
      throw new Error(
        "min_account_sequence_age has been already set - setting min_account_sequence_age would overwrite it."
      );
    }
    if (durationInSeconds < 0) {
      throw new Error("min_account_sequence_age cannot be negative");
    }
    this.minAccountSequenceAge = durationInSeconds;
    return this;
  }
  /**
   * For the transaction to be valid, the current ledger number must be at least
   * `minAccountSequenceLedgerGap` greater than sourceAccount's ledger sequence.
   * Internally this will set the `minAccountSequenceLedgerGap` precondition.
   *
   * @param gap - The minimum number of ledgers between source account
   *     sequence and the ledger number when this transaction will become valid.
   *     If the value is `0`, the transaction is unrestricted by the account
   *     sequence ledger. Cannot be negative.
   */
  setMinAccountSequenceLedgerGap(gap) {
    if (this.minAccountSequenceLedgerGap !== null) {
      throw new Error(
        "min_account_sequence_ledger_gap has been already set - setting min_account_sequence_ledger_gap would overwrite it."
      );
    }
    if (gap < 0) {
      throw new Error("min_account_sequence_ledger_gap cannot be negative");
    }
    this.minAccountSequenceLedgerGap = gap;
    return this;
  }
  /**
   * For the transaction to be valid, there must be a signature corresponding to
   * every Signer in this array, even if the signature is not otherwise required
   * by the sourceAccount or operations. Internally this will set the
   * `extraSigners` precondition.
   *
   * @param extraSigners - required extra signers (as {@link StrKey}s)
   */
  setExtraSigners(extraSigners) {
    if (!Array.isArray(extraSigners)) {
      throw new Error("extra_signers must be an array of strings.");
    }
    if (this.extraSigners !== null) {
      throw new Error(
        "extra_signers has been already set - setting extra_signers would overwrite it."
      );
    }
    if (extraSigners.length > 2) {
      throw new Error("extra_signers cannot be longer than 2 elements.");
    }
    this.extraSigners = [...extraSigners];
    return this;
  }
  /**
   * Set network passphrase for the Transaction that will be built.
   *
   * @param networkPassphrase - passphrase of the target Stellar
   *     network (e.g. "Public Global Stellar Network ; September 2015").
   */
  setNetworkPassphrase(networkPassphrase) {
    this.networkPassphrase = networkPassphrase;
    return this;
  }
  /**
   * Sets the transaction's internal Soroban transaction data (resources,
   * footprint, etc.).
   *
   * For non-contract(non-Soroban) transactions, this setting has no effect. In
   * the case of Soroban transactions, this is either an instance of
   * {@link xdr.SorobanTransactionData} or a base64-encoded string of said
   * structure. This is usually obtained from the simulation response based on a
   * transaction with a Soroban operation (e.g.
   * {@link Operation.invokeHostFunction}, providing necessary resource
   * and storage footprint estimations for contract invocation.
   *
   * @param sorobanData - the {@link xdr.SorobanTransactionData} as a raw xdr
   *    object or a base64 string to be decoded
   *
   * @see {@link SorobanDataBuilder}
   */
  setSorobanData(sorobanData) {
    this.sorobanData = new SorobanDataBuilder(sorobanData).build();
    return this;
  }
  /**
   * Creates and adds an invoke host function operation for transferring SAC tokens.
   * This method removes the need for simulation by handling the creation of the
   * appropriate authorization entries and ledger footprint for the transfer operation.
   *
   * @param destination - the address of the recipient of the SAC transfer (a G, M, C or W address)
   * @param asset - the SAC asset to be transferred
   * @param amount - the amount of tokens to be transferred in 7 decimals. IE 1 token with 7 decimals of precision would be represented as "1_0000000"
   * @param sorobanFees - optional Soroban fees for the transaction to override the default fees used
   *
   * @throws If the builder's source is a muxed (`M...`) account.
   */
  addSacTransferOperation(destination, asset, amount, sorobanFees) {
    this.assertSorobanSourceNotMuxed();
    if (BigInt(amount) <= 0n) {
      throw new Error("Amount must be a positive integer");
    } else if (BigInt(amount) > Int64.MAX_VALUE) {
      throw new Error("Amount exceeds maximum value for i64");
    }
    if (sorobanFees) {
      const { instructions, readBytes, writeBytes, resourceFee } = sorobanFees;
      const U32_MAX = 4294967295;
      if (instructions <= 0 || instructions > U32_MAX) {
        throw new Error(
          `instructions must be greater than 0 and at most ${U32_MAX}`
        );
      }
      if (readBytes <= 0 || readBytes > U32_MAX) {
        throw new Error(
          `readBytes must be greater than 0 and at most ${U32_MAX}`
        );
      }
      if (writeBytes <= 0 || writeBytes > U32_MAX) {
        throw new Error(
          `writeBytes must be greater than 0 and at most ${U32_MAX}`
        );
      }
      if (resourceFee <= 0n || resourceFee > Int64.MAX_VALUE) {
        throw new Error(
          "resourceFee must be greater than 0 and at most i64 max"
        );
      }
    }
    const isDestinationContract = StrKey.isValidContract(destination) || StrKey.isValidMuxedContract(destination);
    if (!isDestinationContract) {
      if (!StrKey.isValidEd25519PublicKey(destination) && !StrKey.isValidMed25519PublicKey(destination)) {
        throw new Error(
          "Invalid destination address. Must be a valid Stellar address or contract ID."
        );
      }
    }
    const destinationBaseAddress = extractBaseAddress(destination);
    const source = this.source.accountId();
    if (destinationBaseAddress === source) {
      throw new Error("Destination cannot be the same as the source account.");
    }
    if (this.networkPassphrase === null) {
      throw new Error(
        "networkPassphrase must be set to add a SAC transfer operation"
      );
    }
    const contractId = asset.contractId(this.networkPassphrase);
    const functionName = "transfer";
    const args = [
      nativeToScVal(source, { type: "address" }),
      nativeToScVal(destination, { type: "address" }),
      nativeToScVal(amount, { type: "i128" })
    ];
    const isAssetNative = asset.isNative();
    const auths = new SorobanAuthorizationEntry({
      credentials: SorobanCredentials.sorobanCredentialsSourceAccount(),
      rootInvocation: new SorobanAuthorizedInvocation({
        function: SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new InvokeContractArgs({
            contractAddress: Address.fromString(contractId).toScAddress(),
            functionName,
            args
          })
        ),
        subInvocations: []
      })
    });
    const footprint = new LedgerFootprint({
      readOnly: [
        LedgerKey.contractData(
          new LedgerKeyContractData({
            contract: Address.fromString(contractId).toScAddress(),
            key: ScVal.scvLedgerKeyContractInstance(),
            durability: ContractDataDurability.persistent
          })
        )
      ],
      readWrite: []
    });
    if (isDestinationContract) {
      footprint.readWrite.push(
        LedgerKey.contractData(
          new LedgerKeyContractData({
            contract: Address.fromString(contractId).toScAddress(),
            key: ScVal.scvVec([
              nativeToScVal("Balance", { type: "symbol" }),
              nativeToScVal(destinationBaseAddress, { type: "address" })
            ]),
            durability: ContractDataDurability.persistent
          })
        )
      );
      if (!isAssetNative) {
        const assetIssuer = asset.getIssuer();
        if (!assetIssuer) {
          throw new Error("Asset issuer must be set for non-native assets.");
        }
        footprint.readOnly.push(
          LedgerKey.account(
            new LedgerKeyAccount({
              accountId: Keypair.fromPublicKey(assetIssuer).xdrPublicKey()
            })
          )
        );
      }
    } else if (isAssetNative) {
      footprint.readWrite.push(
        LedgerKey.account(
          new LedgerKeyAccount({
            accountId: Keypair.fromPublicKey(
              destinationBaseAddress
            ).xdrPublicKey()
          })
        )
      );
    } else if (asset.getIssuer() !== destinationBaseAddress) {
      footprint.readWrite.push(
        LedgerKey.trustline(
          new LedgerKeyTrustLine({
            accountId: Keypair.fromPublicKey(
              destinationBaseAddress
            ).xdrPublicKey(),
            asset: asset.toTrustLineXdrObject()
          })
        )
      );
    }
    if (asset.isNative()) {
      footprint.readWrite.push(
        LedgerKey.account(
          new LedgerKeyAccount({
            accountId: Keypair.fromPublicKey(source).xdrPublicKey()
          })
        )
      );
    } else if (asset.getIssuer() !== source) {
      footprint.readWrite.push(
        LedgerKey.trustline(
          new LedgerKeyTrustLine({
            accountId: Keypair.fromPublicKey(source).xdrPublicKey(),
            asset: asset.toTrustLineXdrObject()
          })
        )
      );
    }
    const defaultPaymentFees = {
      instructions: 4e5,
      readBytes: 1e3,
      writeBytes: 1e3,
      resourceFee: BigInt(5e6)
    };
    const sorobanData = new SorobanTransactionData({
      resources: new SorobanResources({
        footprint,
        instructions: sorobanFees ? sorobanFees.instructions : defaultPaymentFees.instructions,
        diskReadBytes: sorobanFees ? sorobanFees.readBytes : defaultPaymentFees.readBytes,
        writeBytes: sorobanFees ? sorobanFees.writeBytes : defaultPaymentFees.writeBytes
      }),
      ext: SorobanTransactionDataExt.v0(),
      resourceFee: Int64(
        sorobanFees ? sorobanFees.resourceFee : defaultPaymentFees.resourceFee
      )
    });
    const operation = Operation2.invokeContractFunction({
      contract: contractId,
      function: functionName,
      args,
      auth: [auths]
    });
    this.setSorobanData(sorobanData);
    return this.addOperation(operation);
  }
  // Core rejects any Soroban transaction with a muxed source account.
  assertSorobanSourceNotMuxed() {
    if (StrKey.isValidMed25519PublicKey(this.source.accountId())) {
      throw new Error(
        "Soroban transactions cannot use a muxed source account; use the base account"
      );
    }
  }
  // Core also rejects a muxed operation source and a memo.
  assertValidSoroban() {
    this.assertSorobanSourceNotMuxed();
    if (this.operations.some(
      (op) => op.sourceAccount?.type === "keyTypeMuxedEd25519"
    )) {
      throw new Error(
        "Soroban operations cannot use a muxed source account; use the base account"
      );
    }
    if (this.memo.type !== "none") {
      throw new Error("Soroban transactions cannot have a memo");
    }
  }
  /**
   * Builds the transaction and increments the source account's sequence
   * number by 1.
   *
   * @throws If a Soroban transaction has a muxed (`M...`) source account,
   *    on the transaction or an operation, or has a memo. Also if the Soroban
   *    data's `resourceFee` is below 0, or if the total fee is above the uint32
   *    maximum.
   */
  build() {
    const isSoroban = this.sorobanData !== null || this.operations.some((op) => SOROBAN_OPERATION_TYPES.has(op.body.type));
    if (isSoroban) {
      this.assertValidSoroban();
    }
    const sequenceNumber = new BigNumber2(this.source.sequenceNumber()).plus(1);
    const fee = new BigNumber2(this.baseFee).times(this.operations.length).toNumber();
    if (fee > UINT32_MAX) {
      throw new Error(
        `Total fee (baseFee * operations) exceeds the maximum uint32 value (${UINT32_MAX}). Got ${fee} from baseFee=${this.baseFee} and ${this.operations.length} operation(s).`
      );
    }
    const attrs = {
      fee,
      seqNum: Int64.fromString(sequenceNumber.toString()),
      memo: this.memo ? this.memo.toXdrObject() : null
    };
    if (this.timebounds === null || typeof this.timebounds.minTime === "undefined" || typeof this.timebounds.maxTime === "undefined") {
      throw new Error(
        "TimeBounds has to be set or you must call setTimeout(TimeoutInfinite)."
      );
    }
    if (isValidDate(this.timebounds.minTime)) {
      this.timebounds.minTime = Math.floor(
        this.timebounds.minTime.getTime() / 1e3
      );
    }
    if (isValidDate(this.timebounds.maxTime)) {
      this.timebounds.maxTime = Math.floor(
        this.timebounds.maxTime.getTime() / 1e3
      );
    }
    const minTime = Uint64.fromString(this.timebounds.minTime.toString());
    const maxTime = Uint64.fromString(this.timebounds.maxTime.toString());
    const timeBounds = new TimeBounds({ minTime, maxTime });
    if (this.hasV2Preconditions()) {
      let ledgerBounds = null;
      if (this.ledgerbounds !== null) {
        ledgerBounds = new LedgerBounds({
          minLedger: this.ledgerbounds.minLedger ?? 0,
          maxLedger: this.ledgerbounds.maxLedger ?? 0
        });
      }
      const minSeqNum = this.minAccountSequence ? Int64.fromString(this.minAccountSequence) : null;
      const minSeqAge = Uint64.fromString(
        this.minAccountSequenceAge !== null ? this.minAccountSequenceAge.toString() : "0"
      );
      const minSeqLedgerGap = this.minAccountSequenceLedgerGap || 0;
      const extraSigners = this.extraSigners !== null ? this.extraSigners.map((s) => SignerKey.decodeAddress(s)) : [];
      attrs.cond = Preconditions.precondV2(
        new PreconditionsV2({
          timeBounds,
          ledgerBounds,
          minSeqNum,
          minSeqAge,
          minSeqLedgerGap,
          extraSigners
        })
      );
    } else {
      attrs.cond = Preconditions.precondTime(timeBounds);
    }
    attrs.sourceAccount = decodeAddressToMuxedAccount(this.source.accountId());
    if (this.sorobanData) {
      attrs.ext = TransactionExt.sorobanData(this.sorobanData);
      attrs.fee = new BigNumber2(attrs.fee).plus(this.sorobanData.resourceFee.toString()).toNumber();
      if (attrs.fee > UINT32_MAX) {
        throw new Error(
          `Total fee (baseFee * operations + resourceFee) exceeds the maximum uint32 value (${UINT32_MAX}). Got ${attrs.fee}.`
        );
      }
      checkResourceFee(this.sorobanData.resourceFee);
    } else {
      attrs.ext = TransactionExt.v0();
    }
    const xtx = new Transaction$1({
      ...attrs,
      operations: this.operations
    });
    const txEnvelope = TransactionEnvelope.envelopeTypeTx(
      new TransactionV1Envelope({ tx: xtx, signatures: [] })
    );
    if (this.networkPassphrase === null) {
      throw new Error("networkPassphrase must be set to build a transaction");
    }
    const tx = new Transaction2(txEnvelope, this.networkPassphrase);
    this.source.incrementSequenceNumber();
    return tx;
  }
  /**
   * Checks whether any v2 preconditions have been set on this builder.
   */
  hasV2Preconditions() {
    return this.ledgerbounds !== null || this.minAccountSequence !== null || this.minAccountSequenceAge !== null || this.minAccountSequenceLedgerGap !== null || this.extraSigners !== null && this.extraSigners.length > 0;
  }
  /**
   * Builds a {@link FeeBumpTransaction}, enabling you to resubmit an existing
   * transaction with a higher fee.
   *
   * @param feeSource - account paying for the transaction,
   *     in the form of either a Keypair (only the public key is used) or
   *     an account ID (in G... or M... form, but refer to `withMuxing`)
   * @param baseFee - max fee willing to pay per operation
   *     in inner transaction (**in stroops**)
   * @param innerTx - {@link Transaction} to be bumped by
   *     the fee bump transaction
   * @param networkPassphrase - passphrase of the target
   *     Stellar network (e.g. "Public Global Stellar Network ; September 2015",
   *     see {@link Networks})
   *
   * @remarks
   * **TODO:** Alongside the next major version bump, this type signature can be
   *       changed to be less awkward: accept a MuxedAccount as the `feeSource`
   *       rather than a keypair or string.
   *
   * Your fee-bump amount should be `>= 10x` the original fee.
   * @see  https://developers.stellar.org/docs/glossary/fee-bumps/#replace-by-fee
   *
   * @throws If the inner transaction's `resourceFee` is below 0 or above 2^50.
   */
  static buildFeeBumpTransaction(feeSource, baseFee, innerTx, networkPassphrase) {
    const innerOps = innerTx.operations.length;
    const minBaseFee = new BigNumber2(BASE_FEE);
    let resourceFee = new BigNumber2(0);
    const env = innerTx.toEnvelope();
    switch (env.type) {
      case "envelopeTypeTx": {
        const ext = env.value.tx.ext;
        const sorobanData = ext.type === "sorobanData" ? ext.value : void 0;
        if (sorobanData) {
          checkResourceFee(sorobanData.resourceFee);
          resourceFee = new BigNumber2(sorobanData.resourceFee.toString());
        }
        break;
      }
    }
    const innerInclusionFee = new BigNumber2(innerTx.fee).minus(resourceFee).div(innerOps);
    const base = new BigNumber2(baseFee);
    if (base.lt(innerInclusionFee)) {
      throw new Error(
        `Invalid baseFee, it should be at least ${innerInclusionFee.toString()} stroops.`
      );
    }
    if (base.lt(minBaseFee)) {
      throw new Error(
        `Invalid baseFee, it should be at least ${minBaseFee.toString()} stroops.`
      );
    }
    let innerTxEnvelope = innerTx.toEnvelope();
    if (innerTxEnvelope.type === "envelopeTypeTxV0") {
      const v0Envelope = innerTxEnvelope.value;
      const v0Tx = v0Envelope.tx;
      const v0TimeBounds = v0Tx.timeBounds;
      if (v0TimeBounds === null) {
        throw new Error("Inner transaction must have time bounds");
      }
      const v1Tx = new Transaction$1({
        sourceAccount: MuxedAccount.keyTypeEd25519(
          v0Tx.sourceAccountEd25519
        ),
        fee: v0Tx.fee,
        seqNum: v0Tx.seqNum,
        cond: Preconditions.precondTime(v0TimeBounds),
        memo: v0Tx.memo,
        operations: v0Tx.operations,
        ext: TransactionExt.v0()
      });
      innerTxEnvelope = TransactionEnvelope.envelopeTypeTx(
        new TransactionV1Envelope({
          tx: v1Tx,
          signatures: v0Envelope.signatures
        })
      );
    }
    let feeSourceAccount;
    if (typeof feeSource === "string") {
      feeSourceAccount = decodeAddressToMuxedAccount(feeSource);
    } else {
      feeSourceAccount = feeSource.xdrMuxedAccount();
    }
    const tx = new FeeBumpTransaction$1({
      feeSource: feeSourceAccount,
      fee: Int64.fromString(
        base.times(innerOps + 1).plus(resourceFee).toString()
      ),
      innerTx: FeeBumpTransactionInnerTx.envelopeTypeTx(
        innerTxEnvelope.value
      ),
      ext: FeeBumpTransactionExt.v0()
    });
    const feeBumpTxEnvelope = new FeeBumpTransactionEnvelope({
      tx,
      signatures: []
    });
    const envelope = TransactionEnvelope.envelopeTypeTxFeeBump(feeBumpTxEnvelope);
    return new FeeBumpTransaction2(envelope, networkPassphrase);
  }
  /**
   * Build a {@link Transaction} or {@link FeeBumpTransaction} from an
   * xdr.TransactionEnvelope.
   *
   * @param envelope - The transaction envelope
   *     object or base64 encoded string.
   * @param networkPassphrase - The network passphrase of the target
   *     Stellar network (e.g. "Public Global Stellar Network ; September
   *     2015"), see {@link Networks}.
   */
  static fromXdr(envelope, networkPassphrase) {
    if (typeof envelope === "string") {
      envelope = markSdkOwned(TransactionEnvelope.fromXdr(envelope, "base64"));
    }
    if (envelope.type === "envelopeTypeTxFeeBump") {
      return new FeeBumpTransaction2(envelope, networkPassphrase);
    }
    return new Transaction2(envelope, networkPassphrase);
  }
  /**
   * @deprecated Use {@link TransactionBuilder.fromXdr} instead.
   * Deprecated in version v17.0.0
   */
  static fromXDR(envelope, networkPassphrase) {
    return _TransactionBuilder.fromXdr(envelope, networkPassphrase);
  }
};
function isValidDate(d) {
  return d instanceof Date && !Number.isNaN(d.getTime());
}
function toEpochSeconds(value) {
  if (value === void 0) {
    return void 0;
  }
  const num = value instanceof Date ? Math.floor(value.getTime() / 1e3) : Number(value);
  if (!Number.isFinite(num) || num % 1 !== 0) {
    throw new Error("timebounds value must be a finite integer or Date");
  }
  return num;
}

// node_modules/@stellar/stellar-sdk/lib/esm/base/network.js
var Networks = /* @__PURE__ */ ((Networks2) => {
  Networks2["PUBLIC"] = "Public Global Stellar Network ; September 2015";
  Networks2["TESTNET"] = "Test SDF Network ; September 2015";
  Networks2["FUTURENET"] = "Test SDF Future Network ; October 2022";
  Networks2["SANDBOX"] = "Local Sandbox Stellar Network ; September 2022";
  Networks2["STANDALONE"] = "Standalone Network ; February 2017";
  return Networks2;
})(Networks || {});
export {
  Account,
  Asset,
  BASE_FEE,
  Keypair,
  Memo,
  Networks,
  Operation2 as Operation,
  TransactionBuilder
};
