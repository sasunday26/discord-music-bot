type Result<T, E> = Ok<T, E> | Err<T, E>;

const ok = <T>(value: T): Result<T, never> => new Ok(value);
const err = <const E>(error: E): Result<never, E> => new Err(error);

class Ok<T, E> {
	readonly kind = "ok";
	readonly value: T;

	constructor(value: T) {
		this.value = value;
	}

	isOk(): this is Ok<T, E> {
		return true;
	}

	isErr(): this is Err<T, E> {
		return false;
	}

	map<U>(f: (value: T) => U): Result<U, E> {
		return new Ok(f(this.value));
	}

	mapErr<F>(_f: (error: E) => F): Result<T, F> {
		return new Ok(this.value);
	}

	andThen<U, F>(f: (value: T) => Result<U, F>): Result<U, E | F> {
		return f(this.value);
	}
}

class Err<T, E> {
	readonly kind = "error";
	readonly error: E;

	constructor(error: E) {
		this.error = error;
	}

	isOk(): this is Ok<T, E> {
		return false;
	}

	isErr(): this is Err<T, E> {
		return true;
	}

	map<U>(_f: (value: T) => U): Result<U, E> {
		return new Err(this.error);
	}

	mapErr<F>(f: (error: E) => F): Result<T, F> {
		return new Err(f(this.error));
	}

	andThen<U, F>(_f: (value: T) => Result<U, F>): Result<U, E | F> {
		return new Err(this.error);
	}
}

const foldM = <Acc, T, E>(
	array: readonly T[],
	initial: Acc,
	f: (acc: Acc, value: T) => Result<Acc, E>,
): Result<Acc, E> => {
	let acc = initial;
	for (const x of array) {
		const next = f(acc, x);
		if (next.isErr()) return next;
		acc = next.value;
	}
	return ok(acc);
};

const mapM = <T, U, E>(
	array: readonly T[],
	f: (value: T) => Result<U, E>,
): Result<readonly U[], E> => {
	const out: U[] = [];

	for (const x of array) {
		const next = f(x);
		if (next.isErr()) return err(next.error);
		out.push(next.value);
	}

	return ok(out);
};

export { err, foldM, mapM, ok, type Result };
