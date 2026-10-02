import { IsString, IsNotEmpty, IsNumber, IsArray, IsOptional } from 'class-validator';

export class CreateAgentDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  slug: string;

  @IsString()
  @IsOptional()
  description: string;

  // Strategy config
  @IsArray()
  @IsString({ each: true })
  marketCategories: string[];

  @IsNumber()
  minProbabilityEdge: number;

  @IsNumber()
  minConfidence: number;

  @IsString()
  liquidityPreference: string;

  // Risk config
  @IsNumber()
  maxPositionSize: number;

  @IsNumber()
  maxDailyLoss: number;

  @IsNumber()
  maxDrawdown: number;

  @IsNumber()
  maxOpenPositions: number;
}
