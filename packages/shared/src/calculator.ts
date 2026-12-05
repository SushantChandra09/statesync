export function evaluateExpression(expression: string): number | null {
  const tokens = expression.replace(/,/g, "").match(/\d+(?:\.\d+)?|[()+\-*/%]|\S/g);
  if (!tokens) return null;
  let position = 0;
  const peek = () => tokens[position];
  const take = () => tokens[position++];

  const parseFactor = (): number => {
    const token = take();
    if (token === "-") return -parseFactor();
    if (token === "+") return parseFactor();
    if (token === "(") {
      const value = parseSum();
      return take() === ")" ? value : NaN;
    }
    return token && /^\d/.test(token) ? Number(token) : NaN;
  };
  const parseTerm = (): number => {
    let value = parseFactor();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const operator = take();
      const right = parseFactor();
      value = operator === "*" ? value * right : operator === "/" ? value / right : value % right;
    }
    return value;
  };
  const parseSum = (): number => {
    let value = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const operator = take();
      const right = parseTerm();
      value = operator === "+" ? value + right : value - right;
    }
    return value;
  };

  if (tokens.length > 120) return null;
  const result = parseSum();
  return position === tokens.length && Number.isFinite(result) ? result : null;
}
