import { PipeTransform, Injectable, BadRequestException } from '@nestjs/common';
import { ZodSchema, ZodError } from 'zod';

@Injectable()
export class ZodValidationPipe implements PipeTransform {
  constructor(private schema: ZodSchema<any>) {}

  transform(value: any) {
    if (value === undefined || value === null) {
      value = {};
    }
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const error: ZodError = result.error;
      const issues = error.issues
        .map((issue) => {
          const path = issue.path.join('.') || 'body';
          return `"${path}": ${issue.message}`;
        })
        .join('; ');
      throw new BadRequestException(`Validation failed: ${issues}`);
    }
    return result.data;
  }
}
