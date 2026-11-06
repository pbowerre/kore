import {
  Controller,
  Post,
  Body,
  Req,
  Headers,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { BillingService } from './billing.service';
import { CreateInvoiceDto, CreateInvoiceSchema } from './dto/create-invoice.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';

@Controller('billing')
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @UseGuards(JwtAuthGuard)
  @Post('invoice')
  async createInvoice(
    @Req() req: any,
    @Body(new ZodValidationPipe(CreateInvoiceSchema)) body: CreateInvoiceDto,
  ) {
    // Invariant 9: Identity strictly from req.user.sub
    const userId = req.user.sub;
    return this.billingService.createInvoice(userId, body.plan, body.months);
  }

  @Post('webhook')
  @HttpCode(HttpStatus.OK)
  async handleWebhook(
    @Req() req: any,
    @Headers('x-nowpayments-sig') signature: string,
  ) {
    // Raw body exclusively for webhook: re-serializing parser breaks signature
    const rawBody = req.rawBody || req.body;
    return this.billingService.handleWebhook(rawBody, signature);
  }

  @UseGuards(JwtAuthGuard)
  @Post('portal')
  async getPortal(@Req() req: any) {
    const userId = req.user.sub;
    return this.billingService.getPortal(userId);
  }

  @UseGuards(JwtAuthGuard)
  @Post('cancel')
  async cancelSubscription(@Req() req: any) {
    const userId = req.user.sub;
    return this.billingService.cancelSubscription(userId);
  }
}
