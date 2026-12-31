import { BadRequestException, Body, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

/** Validates the body. Reports field names only, because values may be passwords or patient data. */
export function ZodBody(schema: z.ZodType): ParameterDecorator {
  const pipe: PipeTransform = {
    transform(value: unknown) {
      const result = schema.safeParse(value);
      if (result.success) return result.data;
      const fields = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
      throw new BadRequestException({
        statusCode: 400,
        code: 'INVALID_INPUT',
        message: 'Some fields are missing or not valid.',
        fields: fields.filter(Boolean),
      });
    },
  };
  return Body(pipe);
}
