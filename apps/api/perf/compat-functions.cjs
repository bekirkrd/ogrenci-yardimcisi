const table = JSON.stringify(require('./weights-v2.json'));
const lower = require('../src/glibc-2-41.json').lower.map((s) =>
  Buffer.from(s).toString('hex'),
);
module.exports = `
CREATE FUNCTION pg_temp.sort_v2(t text) RETURNS bytea
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
DECLARE
  weights constant jsonb := $weights$${table}$weights$;
  w jsonb; i int := 1; cp text;
  a text := ''; b text := ''; c text := ''; d text := ''; rev text := '';
BEGIN
  IF t = '' THEN RETURN ''::bytea; END IF;
  IF length(t)>512 THEN RAISE EXCEPTION 'outside verified length'; END IF;
  WHILE i<=length(t) LOOP
    cp := ascii(substr(t,i,1))::text;
    w := weights -> (cp || ',' || ascii(substr(t,i+1,1))::text);
    IF w IS NULL THEN w := weights -> cp; ELSE i := i+1; END IF;
    IF w IS NULL THEN RAISE EXCEPTION 'outside verified alphabet'; END IF;
    a := a || (w->>0); c := c || (w->>2); d := d || (w->>3);
    IF (w->>4)::boolean THEN rev := (w->>1) || rev;
    ELSE b := b || rev || (w->>1); rev := ''; END IF;
    i := i+1;
  END LOOP;
  RETURN decode(a || '01' || b || rev || '01' || c || '01' || d,'hex');
END $$;
CREATE FUNCTION pg_temp.fold_v2(t text) RETURNS text LANGUAGE sql IMMUTABLE STRICT
SET search_path = pg_catalog AS $$
 SELECT translate(t,convert_from(decode('${lower[0]}','hex'),'UTF8'),
                    convert_from(decode('${lower[1]}','hex'),'UTF8'))
$$;
`;
