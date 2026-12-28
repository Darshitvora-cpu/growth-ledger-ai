import { NextResponse } from 'next/server';
import { AuthError, requireShopContext } from '@/lib/auth';
import { createEmployeeForShop, listEmployeesForShop, PmsError } from '@/lib/services/pms';

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const ctx = await requireShopContext({
      requestedShopId: url.searchParams.get('shopId'),
      requiredPermission: 'REPORTS_PROFIT_READ',
    });
    const employees = await listEmployeesForShop(ctx.shopId);
    return NextResponse.json({ employees });
  } catch (err) {
    if (err instanceof AuthError || err instanceof PmsError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to load employees' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireShopContext({ requiredPermission: 'AI_EXPENSE_CONFIRM' });
    const body = await request.json();
    const emp = await createEmployeeForShop({
      shopId: ctx.shopId,
      actorUserId: ctx.user.id,
      employeeCode: body.employeeCode,
      fullName: body.fullName,
      designation: body.designation,
      department: body.department,
      monthlySalary: body.monthlySalary,
      paymentFrequency: body.paymentFrequency,
    });
    return NextResponse.json(
      { employee: { ...emp, monthlySalaryPaise: emp.monthlySalaryPaise.toString() } },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof AuthError || err instanceof PmsError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: 'Failed to create employee' }, { status: 500 });
  }
}
