import { createClient } from 'npm:@supabase/supabase-js@2.42.0';

Deno.serve(async (req) => {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Content-Type': 'application/json',
  };

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method Not Allowed' }), {
      status: 405,
      headers: corsHeaders,
    });
  }

  try {
    const body = await req.json();
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return new Response(
        JSON.stringify({ error: 'Missing Supabase environment variables' }),
        { status: 500, headers: corsHeaders }
      );
    }

    // Validate required fields
    const { store_name, profit_mode, profit_value, date_from, date_to } = body;

    if (!store_name || !profit_mode || profit_value === undefined) {
      return new Response(
        JSON.stringify({
          error: 'Missing required fields: store_name, profit_mode, profit_value',
        }),
        { status: 400, headers: corsHeaders }
      );
    }

    if (!['percentage', 'fixed'].includes(profit_mode)) {
      return new Response(
        JSON.stringify({ error: 'profit_mode must be "percentage" or "fixed"' }),
        { status: 400, headers: corsHeaders }
      );
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Fetch all orders with their items
    let query = supabase
      .from('orders')
      .select(
        `
        id,
        order_code,
        customer_name,
        customer_phone,
        order_status,
        shipping_type,
        created_at,
        order_items (
          id,
          product_name,
          product_price,
          quantity,
          store_name
        )
      `
      )
      .eq('order_status', 'completed');

    // Apply date range filter if provided
    if (date_from) {
      query = query.gte('created_at', date_from);
    }
    if (date_to) {
      query = query.lte('created_at', date_to);
    }

    const { data: orders, error: ordersError } = await query;

    if (ordersError) {
      console.error('Error fetching orders:', ordersError);
      return new Response(JSON.stringify({ error: ordersError.message }), {
        status: 500,
        headers: corsHeaders,
      });
    }

    if (!orders || orders.length === 0) {
      return new Response(
        JSON.stringify({
          success: true,
          message: 'No completed orders found',
          total_profit: 0,
          total_sales: 0,
          profit_margin: 0,
          total_items: 0,
          order_count: 0,
          items: [],
        }),
        { status: 200, headers: corsHeaders }
      );
    }

    // Process earnings calculation
    const items: any[] = [];
    let totalProfit = 0;
    let totalSales = 0;
    let totalItems = 0;

    orders.forEach((order: any) => {
      if (!order.order_items || !Array.isArray(order.order_items)) return;

      order.order_items.forEach((item: any) => {
        // Only include items from the selected store
        if (item.store_name !== store_name) return;

        const price = parseFloat(item.product_price) || 0;
        const quantity = parseInt(item.quantity) || 0;

        if (!price || !quantity) return;

        const itemSales = price * quantity;
        let itemProfit = 0;

        // Calculate profit based on mode
        if (profit_mode === 'percentage') {
          const profitPercent = parseFloat(profit_value) || 0;
          itemProfit = (price * profitPercent) / 100 * quantity;
        } else if (profit_mode === 'fixed') {
          const fixedProfit = parseFloat(profit_value) || 0;
          itemProfit = fixedProfit * quantity;
        }

        totalProfit += itemProfit;
        totalSales += itemSales;
        totalItems += quantity;

        items.push({
          order_id: order.id,
          order_code: order.order_code,
          product_name: item.product_name,
          product_price: price,
          quantity: quantity,
          item_sales: Math.round(itemSales * 100) / 100,
          item_profit: Math.round(itemProfit * 100) / 100,
          order_date: order.created_at,
          customer_name: order.customer_name,
          shipping_type: order.shipping_type,
        });
      });
    });

    const profitMargin =
      totalSales > 0
        ? Math.round((totalProfit / totalSales) * 10000) / 100
        : 0;
    const uniqueOrders = new Set(items.map((i) => i.order_id)).size;

    return new Response(
      JSON.stringify({
        success: true,
        total_profit: Math.round(totalProfit * 100) / 100,
        total_sales: Math.round(totalSales * 100) / 100,
        profit_margin: profitMargin,
        total_items: totalItems,
        order_count: uniqueOrders,
        items: items,
      }),
      { status: 200, headers: corsHeaders }
    );
  } catch (error) {
    console.error('Error:', error);
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : 'Internal server error',
      }),
      { status: 500, headers: corsHeaders }
    );
  }
});
