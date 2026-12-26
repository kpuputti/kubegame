import { diagnoseManifest, splitPath } from './diagnostics';
import { parseYamlDocs } from './yaml';

const POD = `apiVersion: v1
kind: Pod
metadata:
  name: hello
spec:
  containers:
  - name: app
    image: nginx:1.27
`;

describe('parseYamlDocs', () => {
  it('parses several documents with their start lines', () => {
    const r = parseYamlDocs(`${POD}---\napiVersion: v1\nkind: Service\n`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.docs.map((d) => (d.value as { kind: string }).kind)).toEqual(['Pod', 'Service']);
    expect(r.docs[1]!.startLine).toBe(10);
  });

  it('reports go-yaml wording and line for a bad indent (fixture errors/invalid-yaml.yaml)', () => {
    const r = parseYamlDocs(
      'apiVersion: v1\nkind: Pod\nmetadata:\n  name: broken\nspec:\n  containers:\n  - name: app\n     image: nginx:1.27\n',
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.problem.kubectl).toBe(
      'error converting YAML to JSON: yaml: line 8: mapping values are not allowed in this context',
    );
    expect(r.problem.line).toBe(7);
  });

  it('reports tabs and duplicate keys', () => {
    const tab = parseYamlDocs('apiVersion: v1\nmetadata:\n\tname: x\n');
    expect(!tab.ok && tab.problem.kubectl).toBe(
      'error converting YAML to JSON: yaml: line 3: found character that cannot start any token',
    );
    const dup = parseYamlDocs('apiVersion: v1\nmetadata:\n  name: x\n  name: y\n');
    expect(!dup.ok && dup.problem.kubectl).toBe(
      'error converting YAML to JSON: yaml: unmarshal errors:\n  line 4: key "name" already set in map',
    );
  });
});

describe('diagnoseManifest', () => {
  it('accepts a valid pod', () => {
    expect(diagnoseManifest(POD)).toEqual([]);
  });

  it('points at unknown fields', () => {
    const d = diagnoseManifest(POD.replace('    image:', '    imge: x\n    image:'));
    expect(d).toEqual([{ line: 8, severity: 'error', message: 'unknown field "spec.containers[0].imge"' }]);
  });

  it('points at validation errors', () => {
    const d = diagnoseManifest(POD.replace('    image: nginx:1.27\n', ''));
    expect(d[0]).toMatchObject({ severity: 'error', message: 'spec.containers[0].image: Required value' });
  });

  it('flags a wrong apiVersion on the apiVersion line', () => {
    const d = diagnoseManifest(POD.replace('kind: Pod', 'kind: Deployment'));
    expect(d[0]).toMatchObject({ line: 1, severity: 'error' });
  });

  it('flags unsupported kinds', () => {
    const d = diagnoseManifest('apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: x\n');
    expect(d[0]).toMatchObject({
      line: 2,
      message: 'kind "ConfigMap" is not supported in this simulator yet',
    });
  });

  it('returns the syntax error position', () => {
    const d = diagnoseManifest('a: b\n  c: d\n');
    expect(d).toHaveLength(1);
    expect(d[0]!.severity).toBe('error');
  });

  it('splits paths with indexes', () => {
    expect(splitPath('spec.containers[0].ports[1].name')).toEqual([
      'spec',
      'containers',
      0,
      'ports',
      1,
      'name',
    ]);
  });
});
